// Identificadores sintéticos usados apenas pelo banco efêmero da suíte.
function documentoDeTeste(sufixo) {
    const digito = base => {
        const soma = [...base].reduce((total, caractere, indice) =>
            total + (caractere.charCodeAt(0) - 48) * (2 + (base.length - indice - 1) % 8), 0);
        const resto = soma % 11;
        return resto < 2 ? 0 : 11 - resto;
    };
    const base = 'QAEMPRESA' + sufixo;
    const primeiro = base + digito(base);
    return primeiro + digito(primeiro);
}

export const documentosTeste = {
    principal: documentoDeTeste('A01'),
    outraEmpresa: documentoDeTeste('B01')
};

export const emailsTeste = Object.fromEntries(
    ['admin', 'staff', 'other', 'novo'].map(papel => [papel, papel + '@example.test'])
);
