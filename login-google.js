// A sessão definitiva pertence ao cliente principal. Permissões e convites
// continuam sendo resolvidos em iniciarAppSeguro, inclusive após o OAuth.
(() => {
    'use strict';
    const cfg = window.suiriConfig;
    const native = window.SuiriAndroidNative;
    if (!['producao', 'homologacao'].includes(cfg?.ambiente)
        || !/^\d+-[\w-]+\.apps\.googleusercontent\.com$/.test(cfg.googleWebClientId || '')
        || !window.cliente || window.suiriTeste || (native && !native.googleSignIn)) return;

    const el = id => document.getElementById(id);
    const t = window.suiriIdiomas.t;
    const button = document.createElement('button');
    button.id = 'google-suiri';
    button.type = 'button';
    button.innerHTML = `<svg aria-hidden="true" viewBox="0 0 48 48">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z"/>
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65Z"/>
      <path fill="#FBBC05" d="M10.53 28.59A14.46 14.46 0 0 1 9.77 24c0-1.6.28-3.14.76-4.59l-7.98-6.19A23.87 23.87 0 0 0 0 24c0 3.88.93 7.54 2.56 10.78Z"/>
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.31-8.16 2.31-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z"/>
    </svg><span></span>`;
    const label = () => { button.lastElementChild.textContent = t('Entrar com Google'); };
    label();
    window.addEventListener('suiri-idioma', label);
    el('form-login').prepend(button);
    function busy(value) {
        button.disabled = value;
        button.setAttribute('aria-busy', String(value));
        el('btn-entrar').disabled = value;
    }
    function failure() {
        const out = el('msg-erro');
        out.textContent = t(navigator.onLine ? 'Não foi possível entrar com Google. Tente novamente ou use seu e-mail.'
            : 'Conecte-se à internet para entrar com Google.');
        out.classList.remove('oculto');
    }

    // PKCE por aba. O cliente auxiliar só conserva o verificador do SDK.
    // Cadastro por e-mail e recuperação de senha mantêm o fluxo original.
    const storageKey = 'suiri-google-' + new URL(cfg.supabaseUrl).hostname;
    const verifier = storageKey + '-code-verifier';
    let auth;
    function webAuth() {
        if (!auth) auth = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, {
            auth: {
                storageKey, flowType: 'pkce', detectSessionInUrl: false, autoRefreshToken: false,
                storage: {
                    getItem: key => key === verifier ? sessionStorage.getItem(key) : null,
                    setItem: (key, value) => { if (key === verifier) sessionStorage.setItem(key, value); },
                    removeItem: key => { if (key === verifier) sessionStorage.removeItem(key); }
                }
            }
        }).auth;
        return auth;
    }
    async function web() {
        const target = new URL(cfg.siteAuth);
        if (target.protocol !== 'https:') throw Error();
        // O verificador PKCE precisa nascer na mesma origem que receberá o retorno.
        if (target.origin !== location.origin) {
            target.searchParams.set('entrarGoogle', '1');
            location.assign(target.href);
            return;
        }
        const {data, error} = await webAuth().signInWithOAuth({
            provider: 'google', options: {
                redirectTo: target.href, queryParams: {prompt: 'select_account'}, skipBrowserRedirect: true
            }
        });
        if (error || !sessionStorage.getItem(verifier)) throw Error();
        const url = new URL(data.url);
        if (url.origin !== new URL(cfg.supabaseUrl).origin || !url.searchParams.has('code_challenge')) throw Error();
        location.assign(url.href);
    }
    async function retorno() {
        if (native) return true;
        const url = new URL(location.href);
        const query = url.searchParams;
        const code = query.get('code');
        const err = query.has('error') || new URLSearchParams(url.hash.slice(1)).has('error');
        if (!code && !err && query.get('entrarGoogle') === '1'
            && new URL(cfg.siteAuth).origin === url.origin) {
            history.replaceState(history.state, '', url.pathname);
            busy(true);
            try { await web(); }
            catch { busy(false); failure(); }
            return false;
        }
        if (!code && !err) return true;
        try {
            if (!sessionStorage.getItem(verifier)) {
                if (!code) return true;
                history.replaceState(history.state, '', url.pathname);
                throw Error();
            }
            history.replaceState(history.state, '', url.pathname);
            busy(true);
            if (err) throw Error();
            const {data, error} = await webAuth().exchangeCodeForSession(code);
            if (error || !data?.session) throw Error();
            const {access_token, refresh_token} = data.session;
            const result = await cliente.auth.setSession({access_token, refresh_token});
            if (result.error || !result.data?.session) throw Error();
            return true;
        } catch {
            failure();
            return false;
        } finally {
            try { sessionStorage.removeItem(verifier); } catch {}
            busy(false);
        }
    }

    async function android() {
        const hex = bytes => Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('');
        const nonce = hex(crypto.getRandomValues(new Uint8Array(32)));
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(nonce));
        const hash = hex(new Uint8Array(digest));
        let timer;
        try {
            const token = await new Promise((resolve, reject) => {
                timer = setTimeout(() => reject(Error()), 120000);
                window.suiriGoogleResultado = (key, value) => { if (key === hash) resolve(value); };
                native.googleSignIn(cfg.googleWebClientId, hash);
            });
            if (token === '') return; // Conta não escolhida.
            if (typeof token !== 'string') throw Error();
            const {data, error} = await cliente.auth.signInWithIdToken({provider: 'google', token, nonce});
            if (error || !data?.session?.user) throw Error();
            return data.session.user;
        } finally {
            clearTimeout(timer);
            delete window.suiriGoogleResultado;
        }
    }
    button.onclick = async () => {
        if (button.disabled || el('btn-entrar').disabled || window.cadastroEmAndamento) return;
        if (!navigator.onLine) return failure();
        el('msg-erro').classList.add('oculto');
        el('senha').value = '';
        busy(true);
        try {
            if (!native) { await web(); return; }
            const user = await android();
            if (user && !sessaoSuiriRecarregando) {
                usuarioAtual = user;
                window.suiriAparencia?.preparar(user);
                await window.iniciarApp();
            }
        } catch { failure(); }
        busy(false);
    };
    window.addEventListener('pageshow', event => { if (event.persisted && !native) busy(false); });
    window.suiriGoogle = {retorno, entrar: button.onclick, get ocupado() { return button.disabled; }};
})();
