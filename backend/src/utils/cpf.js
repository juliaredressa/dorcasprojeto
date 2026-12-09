function normalizarCpf(valor) {
  return typeof valor === "string" ? valor.replace(/[.\-\s]/g, "") : "";
}

function cpfValido(valor) {
  if (typeof valor !== "string") return false;

  const texto = valor.trim();
  if (!/^(?:\d{11}|\d{3}\.\d{3}\.\d{3}-\d{2})$/.test(texto)) return false;

  const digitos = normalizarCpf(texto);
  if (/^(\d)\1{10}$/.test(digitos)) return false;

  for (let tamanho = 9; tamanho <= 10; tamanho += 1) {
    let soma = 0;

    for (let i = 0; i < tamanho; i += 1) {
      soma += Number(digitos[i]) * (tamanho + 1 - i);
    }

    const resto = soma % 11;
    const verificador = resto < 2 ? 0 : 11 - resto;
    if (verificador !== Number(digitos[tamanho])) return false;
  }

  return true;
}

module.exports = { cpfValido, normalizarCpf };
