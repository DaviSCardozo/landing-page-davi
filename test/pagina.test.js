const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const raiz = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(raiz, "index.html"), "utf8");
const script = fs.readFileSync(path.join(raiz, "script.js"), "utf8");
const css = fs.readFileSync(path.join(raiz, "style.css"), "utf8");

function montar({ fetch, online = true, limiteImediato = false } = {}) {
    const dom = new JSDOM(html.replace(/<script src="script\.js"><\/script>/, ""), { runScripts: "outside-only" });
    const w = dom.window;
    const chamadas = [];
    Object.defineProperty(w.navigator, "onLine", { get: () => online });
    w.fetch = (url, op) => { chamadas.push({ url, op }); return (fetch || (() => Promise.reject(new Error("sem stub"))))(url, op); };
    if (limiteImediato) w.setTimeout = (f) => setTimeout(f, 0);
    w.eval(script);
    const $ = (s) => w.document.querySelector(s);
    const digitar = (s, v) => { $(s).value = v; $(s).dispatchEvent(new w.Event("input", { bubbles: true })); };
    const enviar = (s) => $(s).dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
    return { w, $, digitar, enviar, chamadas };
}
const esperar = () => new Promise((r) => setTimeout(r, 20));
const ok = (corpo) => () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(corpo) });
const preencher = (p, nome = "Ana", email = "ana@exemplo.com", msg = "Olá, tudo bem?") => {
    p.digitar("#nome", nome); p.digitar("#email", email); p.digitar("#mensagem", msg);
};

test("campos vazios: três erros específicos, foco no primeiro, nada enviado", () => {
    const p = montar();
    p.enviar("#formContato");
    assert.match(p.$("#nome-erro").textContent, /vazio/);
    assert.match(p.$("#email-erro").textContent, /vazio/);
    assert.match(p.$("#mensagem-erro").textContent, /vazia/);
    assert.equal(p.$("#nome").getAttribute("aria-invalid"), "true");
    assert.equal(p.w.document.activeElement.id, "nome");
    assert.equal(p.chamadas.length, 0);
});

test("e-mail inválido diz o que corrigir e não envia", () => {
    for (const email of ["ana", "ana@", "@x.com", "ana@x", "a na@x.com", "a@@x.com", "ana@x.", "ana@.com"]) {
        const p = montar();
        preencher(p, "Ana", email);
        p.enviar("#formContato");
        assert.ok(p.$("#email-erro").textContent.length > 10, email);
        assert.equal(p.chamadas.length, 0, email);
    }
});

test("limites de nome e mensagem", () => {
    for (const [nome, msg, alvo] of [["A", "Mensagem", "#nome-erro"], ["a".repeat(81), "Mensagem", "#nome-erro"], ["Ana", "oi", "#mensagem-erro"], ["Ana", "a".repeat(1001), "#mensagem-erro"], ["Ana", "     ", "#mensagem-erro"]]) {
        const p = montar();
        preencher(p, nome, "ana@exemplo.com", msg);
        p.enviar("#formContato");
        assert.notEqual(p.$(alvo).textContent, "");
        assert.equal(p.chamadas.length, 0);
    }
});

test("o erro some assim que o campo é corrigido", () => {
    const p = montar();
    p.enviar("#formContato");
    p.digitar("#nome", "Ana");
    assert.equal(p.$("#nome-erro").textContent, "");
    assert.equal(p.$("#nome").hasAttribute("aria-invalid"), false);
});

test("sucesso só quando o serviço confirma; limpa os campos", async () => {
    const p = montar({ fetch: ok({ success: "true" }) });
    preencher(p);
    p.enviar("#formContato");
    assert.equal(p.$("#formContato button").disabled, true);
    assert.equal(p.$("#formContato button").textContent, "Enviando…");
    p.enviar("#formContato");
    await esperar();
    assert.equal(p.chamadas.length, 1, "duplo envio");
    assert.equal(p.$("#msgFormulario").dataset.tipo, "ok");
    assert.equal(p.$("#nome").value, "");
    assert.equal(p.$("#formContato button").disabled, false);
});

test("resposta 200 com success false NÃO é sucesso e mantém o texto", async () => {
    const p = montar({ fetch: ok({ success: "false", message: "needs Activation" }) });
    preencher(p);
    p.enviar("#formContato");
    await esperar();
    assert.equal(p.$("#msgFormulario").dataset.tipo, "erro");
    assert.match(p.$("#msgFormulario").textContent, /não foi enviada/);
    assert.equal(p.$("#nome").value, "Ana");
});

test("sem internet: avisa, não chama o serviço, mantém o texto", () => {
    const p = montar({ online: false });
    preencher(p);
    p.enviar("#formContato");
    assert.match(p.$("#msgFormulario").textContent, /sem internet/);
    assert.equal(p.chamadas.length, 0);
    assert.equal(p.$("#mensagem").value, "Olá, tudo bem?");
});

test("internet cai no meio, HTTP 500 e demora: erro com causa e botão liberado", async () => {
    const abortavel = (url, op) => new Promise((_, rej) => op.signal.addEventListener("abort", () => rej(Object.assign(new Error("x"), { name: "AbortError" }))));
    for (const [opcoes, padrao] of [
        [{ fetch: () => Promise.reject(new TypeError("Failed to fetch")) }, /Verifique sua internet/],
        [{ fetch: () => Promise.resolve({ ok: false, status: 500 }) }, /HTTP 500/],
        [{ fetch: abortavel, limiteImediato: true }, /demorou demais/]
    ]) {
        const p = montar(opcoes);
        preencher(p);
        p.enviar("#formContato");
        await esperar();
        assert.match(p.$("#msgFormulario").textContent, padrao);
        assert.equal(p.$("#formContato button").disabled, false);
        assert.equal(p.$("#nome").value, "Ana");
    }
});

test("CEP vazio, incompleto e com letras: erro e nenhuma busca", () => {
    for (const [valor, padrao] of [["", /vazio/], ["9001", /4 de 8/], ["abcde-fgh", /só números/]]) {
        const p = montar();
        p.digitar("#cep", valor);
        p.enviar("#formCep");
        assert.match(p.$("#cep-erro").textContent, padrao);
        assert.equal(p.chamadas.length, 0);
    }
});

test("CEP: máscara, carregando, sucesso, e dados da API não viram HTML", async () => {
    const p = montar({ fetch: ok({ cep: "90010-000", logradouro: "<img src=x onerror=1>", bairro: "", localidade: "Porto Alegre", uf: "RS" }) });
    p.digitar("#cep", "90010000");
    assert.equal(p.$("#cep").value, "90010-000");
    p.enviar("#formCep");
    assert.match(p.$("#resultado").textContent, /Buscando/);
    await esperar();
    assert.equal(p.chamadas[0].url, "https://viacep.com.br/ws/90010000/json/");
    assert.match(p.$("#resultado").textContent, /Porto Alegre \/ RS/);
    assert.match(p.$("#resultado").textContent, /Não informado/);
    assert.equal(p.$("#resultado img"), null);
});

test("CEP inexistente (erro true ou \"true\") diz para conferir", async () => {
    for (const erro of [true, "true"]) {
        const p = montar({ fetch: ok({ erro }) });
        p.digitar("#cep", "99999999");
        p.enviar("#formCep");
        await esperar();
        assert.match(p.$("#cep-erro").textContent, /não existe/);
        assert.equal(p.$("#buscarCep").disabled, false);
    }
});

test("CEP com a internet caindo ou desligada", async () => {
    for (const [online, padrao] of [[true, /Verifique sua internet/], [false, /sem internet/]]) {
        const p = montar({ online, fetch: () => Promise.reject(new TypeError("Failed to fetch")) });
        p.digitar("#cep", "90010000");
        p.enviar("#formCep");
        await esperar();
        assert.match(p.$("#resultado").textContent, padrao);
        assert.equal(p.$("#buscarCep").disabled, false);
    }
});

test("menu abre, fecha com Escape e devolve o foco", () => {
    const p = montar();
    p.$("#btnMenu").click();
    assert.equal(p.$("#btnMenu").getAttribute("aria-expanded"), "true");
    p.w.document.dispatchEvent(new p.w.KeyboardEvent("keydown", { key: "Escape" }));
    assert.equal(p.$("#btnMenu").getAttribute("aria-expanded"), "false");
    assert.equal(p.w.document.activeElement.id, "btnMenu");
});

test("toda regra de campo está visível e ligada ao campo", () => {
    const d = new JSDOM(html).window.document;
    for (const campo of d.querySelectorAll("input:not([name=_honey]), textarea")) {
        const ids = campo.getAttribute("aria-describedby").split(" ");
        assert.ok(d.getElementById(ids[0]).textContent.trim(), campo.id);
        assert.ok(d.querySelector(`label[for="${campo.id}"]`), campo.id);
    }
});

test("página: sem link morto, arquivos existem, um h1, metadados", () => {
    const d = new JSDOM(html).window.document;
    for (const a of d.querySelectorAll('a[href^="#"]')) assert.ok(d.querySelector(a.getAttribute("href")), a.getAttribute("href"));
    for (const e of d.querySelectorAll("img[src], link[href]:not([rel=canonical]), script[src]")) {
        const u = e.getAttribute("src") || e.getAttribute("href");
        assert.ok(!/^https?:/.test(u), "dependência externa: " + u);
        assert.ok(fs.existsSync(path.join(raiz, u)), u);
    }
    for (const m of css.matchAll(/url\("([^"]+)"\)/g)) assert.ok(fs.existsSync(path.join(raiz, m[1])), m[1]);
    assert.equal(d.querySelectorAll("h1").length, 1);
    assert.equal(d.documentElement.lang, "pt-BR");
    for (const s of ['meta[name=description]', 'meta[property="og:image"]', 'meta[property="og:title"]', "link[rel=icon]"]) assert.ok(d.querySelector(s), s);
    const n = d.querySelectorAll(".projeto").length;
    assert.equal(n, 3);
    for (const img of d.querySelectorAll("img")) assert.ok(img.alt.trim());
});

test("nada proibido publicado", () => {
    const tudo = html + script + fs.readFileSync(path.join(raiz, "README.md"), "utf8");
    assert.doesNotMatch(tudo, /drive\.google|linkhora|smartbox|pureza/i);
    assert.doesNotMatch(html, /Engenheiro/);
    const emails = new Set((html + script).match(/[\w.+-]+@[\w-]+\.[a-z]+(\.[a-z]+)?/gi));
    emails.delete("nome@provedor.com");
    assert.deepEqual([...emails], ["dev.davicardozo@gmail.com"]);
});

test("a foto original, com o título não publicado escrito no quadro, não é usada na página", () => {
  // O recorte img/perfil.webp tira o quadro. Ao trocar a foto, conferir também o texto DENTRO da imagem.
  const html = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "index.html"), "utf8");
  assert.ok(!html.includes("perfil-trabalho"));
  assert.ok(!require("node:fs").existsSync(require("node:path").join(__dirname, "..", "img", "perfil-trabalho.png")));
});

test("revisão: e-mail com caractere inválido não é enviado; válidos passam", () => {
    for (const email of ["ana@x,y.com", "ana@-.com", "a,b@x.com", "<ana>@x.com"]) {
        const p = montar({ fetch: ok({ success: "true" }) });
        preencher(p, "Ana", email);
        p.enviar("#formContato");
        assert.notEqual(p.$("#email-erro").textContent, "", email);
        assert.equal(p.chamadas.length, 0, email);
    }
    for (const email of ["ana.b+c@sub.exemplo.com.br", "o'neil@x-y.com", "a@açúcar.com.br"]) {
        const p = montar({ fetch: ok({ success: "true" }) });
        preencher(p, "Ana", email);
        p.enviar("#formContato");
        assert.equal(p.chamadas.length, 1, email);
    }
});

test("revisão: campos travados durante o envio e a busca, liberados depois", async () => {
    const p = montar({ fetch: ok({ success: "true", erro: true }) });
    preencher(p);
    p.enviar("#formContato");
    p.digitar("#cep", "99999999");
    p.enviar("#formCep");
    for (const s of ["#nome", "#email", "#mensagem", "#cep"]) assert.equal(p.$(s).readOnly, true, s);
    await esperar();
    for (const s of ["#nome", "#email", "#mensagem", "#cep"]) assert.equal(p.$(s).readOnly, false, s);
});

test("revisão: CEP colado com ponto cabe no campo e é formatado", () => {
    const p = montar();
    assert.ok(p.$("#cep").maxLength >= "90.010-000".length);
    p.digitar("#cep", "90.010-000");
    assert.equal(p.$("#cep").value, "90010-000");
});

test("e-mail: 254 caracteres passa, 255 não é enviado", () => {
    for (const [total, enviados] of [[254, 1], [255, 0]]) {
        const p = montar({ fetch: ok({ success: "true" }) });
        preencher(p, "Ana", "a".repeat(total - "@x.com".length) + "@x.com");
        p.enviar("#formContato");
        assert.equal(p.chamadas.length, enviados, total + " caracteres");
        assert.equal(p.$("#email-erro").textContent.includes("254"), enviados === 0);
    }
});

test("CEP: segundo envio durante a busca não dispara outra", async () => {
    const p = montar({ fetch: ok({ erro: true }) });
    p.digitar("#cep", "99999999");
    p.enviar("#formCep");
    p.enviar("#formCep");
    assert.equal(p.chamadas.length, 1);
    await esperar();
});

test("o projeto pessoal retirado não volta para a página", () => {
    const leia = fs.readFileSync(path.join(raiz, "README.md"), "utf8");
    const publicado = [html, script, css, leia, ...fs.readdirSync(path.join(raiz, "img"))].join("\n");
    assert.doesNotMatch(publicado, /controle[\s_-]*financeiro/i);
    const titulos = [...new JSDOM(html).window.document.querySelectorAll(".projeto h3")].map((h) => h.textContent);
    assert.deepEqual(titulos, ["Oferta Super", "Verzel Pass", "Arremate83"]);
});
