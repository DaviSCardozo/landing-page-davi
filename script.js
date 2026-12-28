(function () {
    "use strict";

    var EMAIL_DESTINO = "dev.davicardozo@gmail.com";
    var TEMPO_LIMITE_MS = 15000;

    // Cada validador devolve "" quando o valor está certo, ou o que corrigir.
    var validar = {
        nome: function (v) {
            var t = v.trim();
            if (!t) return "o nome está vazio. Escreva seu nome.";
            if (t.length < 2) return "o nome tem só 1 caractere. Escreva pelo menos 2.";
            if (t.length > 80) return "o nome passou de 80 caracteres. Abrevie.";
            return "";
        },
        email: function (v) {
            var t = v.trim();
            if (!t) return "o e-mail está vazio. Escreva o e-mail em que quer a resposta.";
            if (/\s/.test(t)) return "o e-mail tem espaço. Remova o espaço.";
            var partes = t.split("@");
            if (partes.length !== 2 || !partes[0]) return "o e-mail precisa de um nome, um @ e o provedor, como nome@provedor.com.";
            if (!/^[^.]+(\.[^.]+)+$/.test(partes[1])) return "o que vem depois do @ está incompleto. Use algo como provedor.com.";
            if (!/^[a-z0-9.!#$%&'*+\/=?^_`{|}~-]+$/i.test(partes[0])) return "o e-mail tem um caractere inválido antes do @. Confira o endereço.";
            if (!/^[a-z0-9À-ÿ]([a-z0-9À-ÿ-]*[a-z0-9À-ÿ])?(\.[a-z0-9À-ÿ]([a-z0-9À-ÿ-]*[a-z0-9À-ÿ])?)+$/i.test(partes[1])) return "o que vem depois do @ tem um caractere inválido. Confira o endereço.";
            if (t.length > 254) return "o e-mail passou de 254 caracteres. Confira o endereço.";
            return "";
        },
        mensagem: function (v) {
            var t = v.trim();
            if (!t) return "a mensagem está vazia. Escreva o que você precisa.";
            if (t.length < 5) return "a mensagem está curta demais. Escreva pelo menos 5 caracteres.";
            if (t.length > 1000) return "a mensagem passou de 1000 caracteres. Encurte o texto.";
            return "";
        },
        cep: function (v) {
            var t = v.trim();
            if (!t) return "o CEP está vazio. Digite os 8 números.";
            if (/[^\d\s.\-]/.test(t)) return "o CEP aceita só números. Apague letras e símbolos.";
            var n = t.replace(/\D/g, "").length;
            if (n !== 8) return "o CEP tem " + n + " de 8 números. Confira e complete.";
            return "";
        }
    };

    // fetch com limite de tempo, para a tela nunca ficar presa em "carregando".
    function buscarJson(url, opcoes) {
        var controle = new AbortController();
        var relogio = setTimeout(function () { controle.abort(); }, TEMPO_LIMITE_MS);
        opcoes = opcoes || {};
        opcoes.signal = controle.signal;
        return fetch(url, opcoes)
            .then(function (r) {
                if (!r.ok) {
                    var erro = new Error("HTTP " + r.status);
                    erro.name = "RespostaRuim";
                    throw erro;
                }
                return r.json();
            })
            .finally(function () { clearTimeout(relogio); });
    }

    function causaDaFalha(erro, servico) {
        if (navigator.onLine === false) return "Você está sem internet. Reconecte e tente de novo.";
        if (erro && erro.name === "AbortError") return "O " + servico + " demorou demais para responder. Tente de novo em instantes.";
        if (erro && erro.name === "RespostaRuim") return "O " + servico + " recusou o pedido (" + erro.message + "). Tente de novo mais tarde.";
        return "Não foi possível falar com o " + servico + ". Verifique sua internet e tente de novo.";
    }

    function mostrarErroCampo(campo, texto) {
        document.getElementById(campo.id + "-erro").textContent = texto;
        if (texto) campo.setAttribute("aria-invalid", "true");
        else campo.removeAttribute("aria-invalid");
    }

    function iniciarMenu() {
        var botao = document.getElementById("btnMenu");
        var lista = document.getElementById("listaMenu");
        function definir(aberto) {
            lista.classList.toggle("aberto", aberto);
            botao.setAttribute("aria-expanded", String(aberto));
            botao.textContent = aberto ? "Fechar" : "Menu";
        }
        botao.addEventListener("click", function () {
            definir(botao.getAttribute("aria-expanded") !== "true");
        });
        lista.addEventListener("click", function (e) {
            if (e.target.closest("a")) definir(false);
        });
        document.addEventListener("keydown", function (e) {
            if (e.key === "Escape" && botao.getAttribute("aria-expanded") === "true") {
                definir(false);
                botao.focus();
            }
        });
    }

    function iniciarContato() {
        var form = document.getElementById("formContato");
        var status = document.getElementById("msgFormulario");
        var botao = form.querySelector("button[type='submit']");
        var campos = ["nome", "email", "mensagem"].map(function (id) { return document.getElementById(id); });
        var enviando = false;

        // Com script, as mensagens próprias substituem os balões do navegador.
        form.noValidate = true;

        function avisar(tipo, texto) {
            status.dataset.tipo = tipo;
            status.textContent = texto;
        }

        campos.forEach(function (campo) {
            campo.addEventListener("input", function () {
                if (campo.getAttribute("aria-invalid")) mostrarErroCampo(campo, validar[campo.id](campo.value));
                if (!enviando) avisar("", "");
            });
        });

        form.addEventListener("submit", function (e) {
            e.preventDefault();
            if (enviando) return;

            var invalidos = campos.filter(function (campo) {
                var texto = validar[campo.id](campo.value);
                mostrarErroCampo(campo, texto);
                return texto;
            });
            if (invalidos.length) {
                avisar("erro", "Nada foi enviado. Corrija " + (invalidos.length === 1 ? "o campo marcado." : "os campos marcados."));
                invalidos[0].focus();
                return;
            }
            if (navigator.onLine === false) {
                avisar("erro", "Você está sem internet. Nada foi enviado e o texto continua nos campos.");
                return;
            }

            enviando = true;
            campos.forEach(function (c) { c.readOnly = true; });
            botao.disabled = true;
            botao.textContent = "Enviando…";
            avisar("", "Enviando sua mensagem…");

            var nome = campos[0].value.trim();
            buscarJson("https://formsubmit.co/ajax/" + EMAIL_DESTINO, {
                method: "POST",
                headers: { "Content-Type": "application/json", "Accept": "application/json" },
                body: JSON.stringify({
                    name: nome,
                    email: campos[1].value.trim(),
                    message: campos[2].value.trim(),
                    _subject: "Nova mensagem do Portfólio de " + nome,
                    _honey: form.elements._honey.value
                })
            })
                .then(function (dados) {
                    // O FormSubmit responde 200 mesmo quando não aceita: o que vale é "success".
                    if (!dados || String(dados.success) !== "true") {
                        avisar("erro", "O serviço de envio não aceitou a mensagem, então ela não foi enviada. Escreva para o e-mail abaixo.");
                        return;
                    }
                    form.reset();
                    avisar("ok", "Mensagem entregue ao serviço de envio (FormSubmit). Obrigado pelo contato.");
                })
                .catch(function (erro) {
                    avisar("erro", causaDaFalha(erro, "serviço de envio") + " Não há confirmação de envio e o texto continua nos campos.");
                })
                .finally(function () {
                    enviando = false;
                    campos.forEach(function (c) { c.readOnly = false; });
                    botao.disabled = false;
                    botao.textContent = "Enviar mensagem";
                });
        });
    }

    function paragrafo(classe, texto) {
        var p = document.createElement("p");
        p.className = classe;
        p.textContent = texto;
        return p;
    }

    function iniciarCep() {
        var form = document.getElementById("formCep");
        var campo = document.getElementById("cep");
        var botao = document.getElementById("buscarCep");
        var resultado = document.getElementById("resultado");
        var vazio = "O endereço aparece aqui depois da busca.";

        campo.addEventListener("input", function () {
            // Só formata quando o texto é numérico: letras ficam visíveis para o erro explicar.
            if (!/[^\d\s.\-]/.test(campo.value)) {
                var n = campo.value.replace(/\D/g, "").slice(0, 8);
                campo.value = n.length > 5 ? n.slice(0, 5) + "-" + n.slice(5) : n;
            }
            mostrarErroCampo(campo, "");
            if (!botao.disabled) resultado.replaceChildren(paragrafo("vazio", vazio));
        });

        form.addEventListener("submit", function (e) {
            e.preventDefault();
            if (botao.disabled) return;

            var problema = validar.cep(campo.value);
            mostrarErroCampo(campo, problema);
            if (problema) {
                resultado.replaceChildren(paragrafo("vazio", vazio));
                campo.focus();
                return;
            }

            botao.disabled = true;
            campo.readOnly = true;
            botao.textContent = "Buscando…";
            resultado.replaceChildren(paragrafo("carregando", "Buscando o endereço…"));

            var cep = campo.value.replace(/\D/g, "");
            buscarJson("https://viacep.com.br/ws/" + cep + "/json/")
                .then(function (d) {
                    if (d.erro) {
                        resultado.replaceChildren(paragrafo("vazio", vazio));
                        mostrarErroCampo(campo, "o CEP " + campo.value + " não existe na base do ViaCEP. Confira os números.");
                        return;
                    }
                    var lista = document.createElement("dl");
                    lista.className = "endereco";
                    [["Logradouro", d.logradouro], ["Bairro", d.bairro], ["Cidade / UF", d.localidade + " / " + d.uf], ["CEP", d.cep]]
                        .forEach(function (item) {
                            var linha = document.createElement("div");
                            var dt = document.createElement("dt");
                            var dd = document.createElement("dd");
                            dt.textContent = item[0];
                            dd.textContent = item[1] || "Não informado";
                            linha.append(dt, dd);
                            lista.append(linha);
                        });
                    resultado.replaceChildren(lista);
                })
                .catch(function (erro) {
                    resultado.replaceChildren(paragrafo("falha", causaDaFalha(erro, "ViaCEP")));
                })
                .finally(function () {
                    botao.disabled = false;
                    campo.readOnly = false;
                    botao.textContent = "Buscar CEP";
                });
        });
    }

    iniciarMenu();
    iniciarContato();
    iniciarCep();
})();
