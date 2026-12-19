/* Panoramas do cartão da empresa e das prévias. Todo o desenho é local. */
(() => {
    'use strict';

    const ceu = `
        <defs>
            <linearGradient id="ceu" x2="0" y2="1">
                <stop stop-color="var(--se-ceu)"/><stop offset=".45" stop-color="var(--se-meio)"/>
                <stop offset=".78" stop-color="var(--se-horizonte)"/>
            </linearGradient>
            <radialGradient id="aura">
                <stop stop-color="#fff5b2" stop-opacity=".92"/>
                <stop offset=".46" stop-color="#ffd591" stop-opacity=".45"/>
                <stop offset="1" stop-color="#ffac8f" stop-opacity="0"/>
            </radialGradient>
        </defs>
        <path d="M0 0h400v108H0Z" fill="url(#ceu)"/>
        <g class="se-noite se-cintilar" fill="none" stroke="#fff9d0" stroke-width="1.8" stroke-linecap="round">
            <path d="M20 11h.1M62 16h.1M78 8h.1M138 19h.1M108 7h.1M172 6h.1M211 13h.1M263 4h.1M300 29h.1M336 8h.1M366 18h.1M392 8h.1"/>
            <path d="M92 16v5m-2-2.5h4M281 13v6m-2.5-3h5M186 22v4m-2-2h4" stroke-width="1"/>
        </g>`;

    const astro = (x, y) => `
        <g transform="translate(${x} ${y})">
            <g class="se-dia">
                <circle r="66" fill="url(#aura)"/><circle r="26" fill="#fff3c4" opacity=".25"/>
                <circle r="19" fill="#fff9d3"/>
            </g>
            <g class="se-noite">
                <circle r="29" fill="#fffddd" opacity=".06"/><circle r="22" fill="#fffddd" opacity=".1"/>
                <path d="M6-15A16 16 0 1 0 16 4 14 14 0 0 1 6-15" fill="#ffefbb"/>
            </g>
        </g>`;

    const nuvens = `
        <g class="se-nuvens" fill="var(--se-nuvem)">
            <path d="M-22 29q19-8 43-6 13-14 40-4 17-6 31 5 14-2 25 5Zm99 4h80q-5-4-22-4-17-10-30 0-17-1-28 4"/>
            <path d="M245 25q8-5 28-4 8-7 25-4 14-12 36-4 18-8 36 4 29-1 54 8Zm-29 6q7-4 17-3 14-7 32 3Z"/>
        </g>`;

    const vapor = `
        <g stroke="#fff8ec" stroke-linecap="round" fill="none" stroke-width="2.3">
            <path class="se-vapor" d="M0 0c-9-8 6-10-1-18"/>
            <path class="se-vapor se-vapor-dois" d="M9 2c-7-6 5-9 1-14"/>
        </g>`;

    function torre(x, y, largura, cor, luz) {
        let janelas = '', acesas = '';
        for (let i = 3; i < largura - 4; i += 7) {
            for (let j = 5; j < 96 - y; j += 8) {
                const retangulo = `M${i} ${j}h4v4h-4Z`;
                if ((i + 3 * j + x) % 5 < 2) acesas += retangulo;
                else janelas += retangulo;
            }
        }
        return `<g transform="translate(${x} ${y})">
            <rect width="${largura}" height="100" fill="${cor}"/>
            <path d="M${largura} 0l7 4v100h-7Z" fill="#37255e"/>
            <path d="${janelas}" fill="#dcbeff" opacity=".36"/>
            <path class="se-janelas" d="${acesas}" fill="${luz}"/>
        </g>`;
    }

    const escritorio = `
        ${astro(219, 37)}${nuvens}
        <g class="se-aviao">
            <path d="M-40 8 4 0" stroke="#fff" opacity=".75" stroke-width="1"/>
            <path fill="#fff9e0" d="M-3-4h3l4 2 6-1-5-6 3-.5L16-4q9-2 10 0L16-1 9 6H6l4-6-10 1Z"/>
        </g>
        <path fill="var(--se-longe)" d="M0 61h94V42h18v9h15V34h18v23h18V43h10v8h7V39h9v14h8V49h7v10h21V46h11v6h16V34h14v14h23V29h14v13h14v-7h18v17h65v56H0Z"/>
        <path fill="var(--se-medio)" d="M12 68h90V47h17v19h20V54h17v10h20V48h12v22h13V60h10v-6h11v15h12V56h9V45h19v21h31V54h32V32h18v21h25V39h32v69H12Z"/>
        <g fill="#ffdfad"><path d="M246 49h12v2h-12Zm0 5h12v2h-12Zm-67-2h6v2h-6Zm0 5h6v2h-6Z"/></g>
        ${torre(109, 33, 22, '#855294', '#ffeca0')}
        ${torre(144, 58, 27, '#724689', '#ffc4a6')}
        <path d="M266 36V22h8V12h2v10h7v14Z" fill="#5d427f"/>
        ${torre(258, 30, 33, '#523a80', '#ffe39c')}
        ${torre(300, 48, 22, '#9161a1', '#ffe2bd')}
        ${torre(361, 15, 34, '#483977', '#ffeaab')}
        <path d="M0 64h36V34h30v38h62V54h20v28h30V69h23v16h11V72h13v6h20V64h30v11h33V56h52v15h40v37H0Z" fill="#413068"/>
        <path d="M129 59h16m-16 5h16m174-3h37m-37 5h37m-176 9h17m-17 4h17m53-9h19" stroke="#ffa5a4" stroke-width="2.5"/>
        <path d="M0 86h400v9H0zM32 0h5v87h-5zm144 0h4v87h-4zm151 0h5v87h-5z" fill="#312454"/>
        <path d="M36 1h2v84h-2zm144 0h1v84h-1zm151 0h2v84h-2" fill="#ffb4be"/>
        <path d="M0 91h400v17H0Z" fill="#926094"/>
        <path d="M0 95h223l88 13H0Z" fill="#bc7c9e"/>
        <path d="M0 103h400v5H0Z" fill="#312352"/>
        <!-- Uma luminária articulada, tela, livros e café junto à janela. -->
        <path d="M12 94 37 47 13 19l26-8 22 14" stroke="#26204c" stroke-linejoin="round" stroke-width="5" fill="none"/>
        <circle cx="37" cy="47" r="5" fill="#fea773"/><circle cx="13" cy="19" r="5" fill="#fea773"/>
        <path d="M44 38 25 92h92L68 24Z" fill="#fff2ae" opacity=".29"/>
        <g transform="translate(59 29) rotate(-29)">
            <ellipse cy="7" rx="16" ry="5" fill="#fff0b1"/><path d="M-17 7Q-14-8-5-8v-6H5v6Q14-8 17 7Q0 2-17 7Z" fill="#493575"/>
        </g>
        <path fill="#27214d" d="M3 93q0-5 12-5t12 5Z"/>
        <ellipse cx="117" cy="97" rx="58" ry="4.5" fill="#412358" opacity=".55"/>
        <rect x="72" y="40" width="78" height="47" rx="4" fill="#271d49"/>
        <rect x="76" y="44" width="70" height="37" rx="2" fill="#ece4ff"/>
        <path d="M76 46q0-2 2-2h66q2 0 2 2v4H76Z" fill="#8664c9"/>
        <path d="M80 47h1m3 0h1m3 0h1" stroke="#ffdfae" stroke-width="1.5"/>
        <circle cx="91" cy="65" r="8" fill="none" stroke="#9473e5" stroke-width="4"/>
        <path d="M91 57a8 8 0 0 1 8 8" fill="none" stroke="#ff9963" stroke-width="4"/>
        <path d="M108 72h5v5h-5zm8-6h5v11h-5zm8 2h5v9h-5zm8-9h5v18h-5z" fill="#cfc2fa"/>
        <path class="se-grafico" pathLength="1" d="m108 67 9-6 7 2 13-9" stroke="#6036ba" stroke-width="2" fill="none" stroke-linecap="round"/>
        <path d="M105 87h12v5l9 2v2H96v-2l9-2Z" fill="#36255b"/>
        <path d="M66 96h34l-6 4H57Z" fill="#e6cfff"/>
        <path d="M39 95h24v4H39Z" fill="#f59975"/><path d="M35 90h26v5H35Z" fill="#764898"/>
        <g transform="translate(178 80)">
            ${vapor}
            <rect x="12" y="3" width="9" height="8" rx="4" fill="none" stroke="#ef975f" stroke-width="3"/>
            <path d="M-5 0h20v11q0 5-5 5H0q-5 0-5-5Z" fill="#ffb26d"/>
            <path d="M-5 0h8v16H0q-5 0-5-5Z" fill="#ffda95"/><ellipse cx="5" rx="10" ry="2" fill="#673346"/>
        </g>
        <g transform="translate(301 84)">
            <path d="M0 0Q-18-18-38-17-35 0 0 0M0 0Q-34-22-23-40-3-37 0 0" fill="#245666"/>
            <path d="M0 0Q-9-40 6-48 22-31 0 0M0 0Q16-33 35-32 30-8 0 0" fill="#398b88"/>
            <path d="M0 0q17-23 36-10Q21 1 0 0" fill="#52b59c"/>
            <path d="M-17-4h34l-5 18h-24Z" fill="#ffb885"/><path d="M4-4h13l-5 18H0Z" fill="#d67467"/>
            <path d="M-18-5h36v4h-36Z" fill="#ffe0ac"/>
        </g>`;

    const porto = `
        ${astro(169, 37)}${nuvens}
        <g class="se-aves" stroke="var(--se-ave)" stroke-width="1.8" fill="none" stroke-linecap="round">
            <path d="M86 16q6-2 10 4 4-7 10-6m-1 11q5-2 8 2 2-5 7-5m-45 3q5-1 8 3 2-5 7-5"/>
        </g>
        <path fill="var(--se-longe)" d="M0 32q17-11 43 1l27 12 16-7q15-9 28 2l17 10q18-6 31 3 25-4 38-16 9-7 22 0l32 7q27-21 41-14l35 10q47-24 70-12v53H0Z"/>
        <path fill="var(--se-medio)" d="M0 50q29-15 48-1 12-7 26-2l21 11 14-4 31 8h57l42-14 16 3 50-15 44 6 51-11v52H0Z"/>
        <g fill="var(--se-costa)">
            <path d="M0 62h69l13-6 26 2 22 7h119v-9h12v4h11v-9h24v8h9V48h30v8h28V46h37v34H0Z"/>
            <path d="M108 60v-5l5-4 5 4v5m6 5v-5l5-4 5 4v5"/>
        </g>
        <path d="M110 56h5m12 4h4m145-4h16m18-3h19" stroke="#ffdb8e" stroke-width="2"/>
        <defs>
            <linearGradient id="mar" x2="0" y2="1">
                <stop stop-color="var(--se-mar)"/><stop offset="1" stop-color="var(--se-profundo)"/>
            </linearGradient>
        </defs>
        <path d="M0 65h400v43H0Z" fill="url(#mar)"/>
        <path fill="#fff2bb" opacity=".62" d="M146 65h47l-17 4 24 3-22 3 12 3-10 2-23-1 7-3-25-3 21-3Zm11 19h29l-14 2Zm-11 7h45l-23 4Z"/>
        <g class="se-ondas" stroke="#deffff" stroke-width="1.8" fill="none" stroke-linecap="round">
            <path d="M14 90h24m32-13h17m-2-4h22m17 3h12m-42 17h27m28-24h12m-7 14h26m3 7h10m30-15h15m43-5h28m-33 14h17m11 12h20m6-10h41m-16-5h37M112 101h18m53 3h43m17-7h9m-216-4h18"/>
        </g>
        <!-- Farol e cais de carga. -->
        <path fill="var(--se-costa)" d="M0 63q12-13 29-10l33 3 21 11 4 5H0Z"/>
        <path d="M23 55 29 22h16l5 33Z" fill="#fff0cf"/>
        <path d="M39 22h6l5 33H39Z" fill="#ccbdb2"/>
        <path d="m26 37 2-8h18l1 8Zm-3 16 2-8h24l1 8Z" fill="#ed6145"/>
        <path d="M24 23h26v3H24zm5-11h16v11H29Zm-3 0L37 4l11 8Z" fill="#13364a"/>
        <path class="se-noite se-facho" d="M37 18 146 1v31Z" fill="#fffac4" opacity=".36"/>
        <rect class="se-luz" x="32" y="14" width="10" height="7" rx="1" fill="#ffe89b"/>
        <path d="M34 56V46q4-5 7 0v10" fill="#183e52"/>
        <path d="M0 68h59l28 8H0Z" fill="#134356"/>
        <g transform="translate(320 4)">
            <path d="M-54 20 3 3l32 17M-10 60 3 21l14 39M-12 49h28M-8 41h19" stroke="#174256" stroke-width="2.8" fill="none"/>
            <path d="M3 0v43M-57 20h95" stroke="#ed854b" stroke-width="5"/>
            <path d="M-8 22H9v10H-8Zm30-10h16v7H22Z" fill="#185068"/>
            <path d="M-5 23h7v4h-7Z" fill="#fff0b0"/>
            <path class="se-cabos" d="M-46 20v15m11-15v15" stroke="#133749" stroke-width="1.4"/>
            <g class="se-carga">
                <path d="M-52 34h23v10h-23Z" fill="#ffa648"/><path d="M-47 36v6m6-6v6m6-6v6" stroke="#c75d32" stroke-width="2"/>
            </g>
        </g>
        <path fill="#124157" d="M258 63h142v12H258Z"/>
        <path d="M298 57h22v7h-22Zm46-6h30v13h-30Z" fill="#ff8d5c"/>
        <path d="M323 53h20v11h-20Zm54-7h23v18h-23Z" fill="#3fa19d"/>
        <!-- Barco de serviço com casaria, bandeira e reflexo. -->
        <g class="se-travessia">
            <path d="M113 91q39 14 114 1l-29 6 13 3-80-3 15-2Z" fill="#00465f" opacity=".48"/>
            <g class="se-barco">
                <path d="M156 67V31m0 5-32 34m32-36 48 34m-22-4V42" stroke="#173b53" stroke-width="1.7" fill="none"/>
                <path d="M156 29q9 3 19 1l-3 4 3 5q-10 1-19-2Z" fill="#ff7050"/>
                <path fill="#e15b43" d="M137 67V55h10v12Zm57 2V46h9v23Z"/>
                <path fill="#123956" d="M137 56v-4h10v4Zm57-6v-6h9v6Z"/>
                <rect x="149" y="49" width="39" height="22" rx="2" fill="#ffefc7"/>
                <path d="M145 48h46v4h-46Z" fill="#ed6647"/>
                <path d="M154 55h7v7h-7Zm10 0h7v7h-7Zm10 0h9v7h-9Z" fill="#1a5062"/>
                <path d="M118 69h63l11-5h40q-4 17-24 26h-72Z" fill="#103755"/>
                <path d="M118 69h63l11-5h40l-2 5h-36l-11 5h-60Z" fill="#fff1cf"/>
                <path d="M130 83h86l-8 7h-72Z" fill="#f96947"/>
                <path d="M146 78h.1m11 0h.1m48-4h.1" stroke="#ffdb8d" stroke-width="4" stroke-linecap="round"/>
                <circle cx="181" cy="75" r="5" fill="none" stroke="#ffa958" stroke-width="3.5"/>
            </g>
            <path d="M80 88q36-5 66 2l55 1 31-7q-10 9-42 10l-85-2 17-2Z" fill="#cefff5" opacity=".8"/>
        </g>
        <path d="M0 94h81l32 14H0Z" fill="#12394b"/>
        <path d="M0 92h82l7 4H0Z" fill="#e79962"/>
        <path d="M12 95V75h9v20m38 0V77h9v18m-50-14q24 17 44 0" fill="none" stroke="#193048" stroke-width="4"/>
        <path d="M10 77h13m34 2h13" stroke="#ffc077" stroke-width="3"/>
        <path d="M-3 89q2-18 17-26-2 13-8 19 18-12 26-10-3 10-26 18Z" fill="#1e676c"/>`;

    function toldo(x, y, partes, escala) {
        const listras = Array.from({length: partes}, (_, i) =>
            `<path d="M${i * 15} 0h15v23a7.5 7.5 0 0 1-15 0Z" fill="${i % 2 ? '#ffe8b7' : '#d94332'}"/>`).join('');
        return `<g transform="translate(${x} ${y}) scale(${escala})">${listras}
            <path d="M0 17h${15 * partes}v6H0Z" fill="#842a30" opacity=".2"/>
            <path d="M0 0h${15 * partes}" stroke="#883b34" stroke-width="4"/>
        </g>`;
    }

    const cafe = `
        ${astro(198, 33)}${nuvens}
        <path fill="var(--se-longe)" d="M0 48q79-25 143-3 17 6 31 1 52-23 96-6l130-15v55H0Z"/>
        <path fill="var(--se-medio)" d="M0 38h118l16 12h21V36l9-12 9 12v23h16V49h8v8h12V40h16v13h21l20-27h73v54H0Z"/>
        <path fill="var(--se-costa)" d="M82 75V44h46v9h25v10h24V51h9v16h24v-8h30V42h31V28h45v47Z"/>
        <path d="M133 57h13m14-17h8m-8 6h8m45 0h8m-8 5h8m-2 13h17" stroke="#ffdf8c" stroke-width="3"/>
        <path d="M0 72h400v36H0Z" fill="var(--se-rua)"/>
        <path d="M109 75h158m-95 7h47m-68 5h12m70-4h32m-45 1h5" stroke="#ffdb9a" stroke-width="2"/>
        <g class="se-entrega">
            <path d="M0 0q0-3 3-3h27v7h7l7 8v7H0Z" fill="#ffcb67"/>
            <path d="M31 6h5l5 6H31Z" fill="#64415a"/>
            <path d="M0 16h44v4H0Z" fill="#c14d36"/>
            <path d="M10 19h.2m23 0h.2" stroke="#3b2640" stroke-width="9" stroke-linecap="round"/>
            <path d="M10 19h.2m23 0h.2" stroke="#ffe9b1" stroke-width="3" stroke-linecap="round"/>
            <path d="M10 4h10q0 8-5 8t-5-8M9 13h12" fill="#9d3e32" stroke="#9d3e32"/>
        </g>
        <!-- Fachadas e vitrine da padaria. -->
        <path fill="#784134" d="M0 0h103v89H0zm285 0h115v95H285Z"/>
        <path fill="#ce6841" d="M0 0h96v88H0ZM290 0h110v87H290Z"/>
        <path fill="var(--se-janela)" d="M3 15h86v63H3zm302 2h98v66h-98Z"/>
        <path d="M4 2v78h87V4M20 3v75m44 0V3m-60 56h87m211 14V1m29 74V1m36 77V1" fill="none" stroke="#693544" stroke-width="4"/>
        <path d="M26 55q3-17 15-13l3 13Zm21 0q2-13 10-15 6 4 2 15ZM3 76q7-23 14 0M24 76q6-21 19 0m1 0q8-18 16 0" fill="#e48c40"/>
        <path d="m31 45 4 3m-6 2 4 3m19-8 4 2m-6 3 4 2M28 69l4 3m19-4 3 3" stroke="#ffdc81" stroke-width="2"/>
        <path d="M29 13v16m16-16v15m33-15v24m231-15v14m53-12v19" stroke="#542531" stroke-width="1.5"/>
        <g class="se-luz" fill="#fff4bb"><circle cx="78" cy="37" r="6"/><circle cx="309" cy="36" r="6"/><circle cx="362" cy="43" r="8"/></g>
        <path d="M68 36q11-21 20 0zm230 0q10-19 21 0zm52 7q12-25 24 0Z" fill="#683241"/>
        ${toldo(-6, 2, 8, .93)}${toldo(279, 0, 9, 1)}
        <path d="M102 5q89 25 180 0M107 8h48" fill="none" stroke="#5d3441" stroke-width="1.8"/>
        <g class="se-cintilar" stroke="#fff6af" stroke-linecap="round" stroke-width="4">
            <path d="M161 17v1m24 0v1m23-1v1m24-2v1m24-5v1"/>
        </g>
        <g transform="translate(134 8)">
            <g class="se-placa">
                <path d="M-6 0v10M6 0v10" stroke="#673142" stroke-width="2"/>
                <circle cy="26" r="21" fill="#5a2836"/>
                <circle cy="26" r="18.5" stroke="#ffbb65" stroke-width="1.5" fill="none"/>
                <path d="M-10 24H6v3Q6 34-2 34T-10 27ZM-10 36H9" fill="#ffe1a1" stroke="#ffe1a1" stroke-width="1.5"/>
                <path d="M6 25q9-1 5 4-2 2-6 1m-9-9q-4-3 0-7m5 7q-3-3 0-5" fill="none" stroke="#ffe1a1" stroke-width="2" stroke-linecap="round"/>
            </g>
        </g>
        <g fill="#41604d">
            <path d="M267 85V49h5v36Z"/>
            <path d="M264 59q-14 7-18-8-9-9 2-18-2-14 11-13 10-12 18 0 13-2 15 15 10 14-5 21-10 7-23 3Z"/>
        </g>
        <path d="M242 43q-1-8 6-10-2-14 11-13 10-12 18 0 8-2 13 7-12-2-15 7-12-3-15 7Z" fill="#8f9f52"/>
        <path d="M0 90h400v18H0Z" fill="#793837"/>
        <path d="M0 94h400v8H0Z" fill="#b6593e"/>
        <path d="M244 90h156v5H244Z" fill="#e6a164"/>
        <!-- Mesa de madeira, louça e croissant. -->
        <g transform="translate(272 66)">
            <ellipse cx="0" cy="30" rx="40" ry="4.5" fill="#773341"/>
            <ellipse cx="0" cy="26" rx="36" ry="4.5" fill="#ffe1ad"/>
            <path d="M21 4h10q13 0 5 10-4 5-18 5" fill="none" stroke="#fff4d9" stroke-width="5"/>
            <path d="M-25 0h50q-1 26-25 26T-25 0Z" fill="#fff6d8"/>
            <path d="M-24 2q4 25 28 24-13-8-13-23Z" fill="#f4c08e"/>
            <ellipse rx="25" ry="5.5" fill="#ffeacf"/><ellipse cy=".6" rx="21" ry="3.7" fill="#883f27"/>
            <path d="M-9 0q5-3 9 0 6-3 10 0L0 3Z" fill="#ffcc8c"/>
            <g transform="translate(-6 -5) scale(1.3)">${vapor}</g>
        </g>
        <g transform="translate(206 94)">
            <ellipse rx="30" ry="4" fill="#70332e"/>
            <path d="M-26-1q5-11 11-10Q-9-19 0-15q9-4 15 5Q23-9 25 0l-15-3Q0 1-10-3Z" fill="#ffb04d" stroke="#c55e2a" stroke-width="1.5"/>
            <path d="M-15-11l3 7m6-12 2 11m11-11L5-5m10-6-3 7" stroke="#f58535" stroke-width="2.4"/>
        </g>
        <path d="M49 78Q14 74 11 53q22 2 31 17-6-29 6-32 13 11 7 31 14-24 30-21-5 19-31 30" fill="#355a4b"/>
        <path d="M51 77Q18 70 15 85q19 0 29-4M49 74q10-14 36-4-11 14-32 11" fill="#7b9a57"/>
        <path d="M30 76h39l-6 23H36Z" fill="#dd6944"/><path d="M29 75h41v6H29Z" fill="#ffbc70"/>`;

    const cenarios = {leve: escritorio, 'elegante-1': porto, 'elegante-2': cafe};
    const cartoes = [...document.querySelectorAll('[data-suiri-cena]')];
    let visual;

    function desenhar(cartao) {
        if (cartao.dataset.suiriCena === visual) return;
        const prefixo = 'se-' + cartoes.indexOf(cartao) + '-';
        // Gradientes da mesma cena precisam de IDs distintos no acesso, no app e nas prévias.
        const desenho = (ceu + cenarios[visual]).replaceAll('id="', 'id="' + prefixo).replaceAll('url(#', 'url(#' + prefixo);
        cartao.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 108" aria-hidden="true" focusable="false">${desenho}</svg>`;
        cartao.dataset.suiriCena = visual;
    }

    // Só montar o SVG quando o cartão aparecer, inclusive nas configurações recolhidas.
    const observador = 'IntersectionObserver' in window && new IntersectionObserver(entradas => {
        for (const {target, isIntersecting} of entradas) {
            target.classList.toggle('se-pausado', !isIntersecting);
            if (isIntersecting) desenhar(target);
        }
    });
    for (const cartao of cartoes) {
        if (observador) {
            cartao.classList.add('se-pausado');
            observador.observe(cartao);
        }
    }
    window.suiriDesenharCenas = nome => {
        if (!Object.hasOwn(cenarios, nome)) return;
        visual = nome;
        for (const cartao of cartoes) {
            if (!cartao.classList.contains('se-pausado')) desenhar(cartao);
        }
    };
})();
