#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Gera luna/api/indice-institucional.json a partir das paginas do site do CFN
(WordPress REST) — parse por estrutura HTML (Elementor).

Estrutura de saida: diretoria, comissoes, conselheiros (efetivos/suplentes),
colaboradores e equipe (quem-e-quem).

Uso:  python gerar-indice-institucional.py
Sem dependencias externas (somente stdlib).
"""
import json, re, html, os, urllib.request

BASE = "https://cfn.org.br/wp-json/wp/v2/pages?slug={}&_fields=slug,title,link,content"
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "indice-institucional.json")

PAGINAS = {
    "diretoria": "diretoria-2",
    "comissoes": "comissoes-2",
    "conselheiros": "efetivos-e-suplentes-2",
    "colaboradores": "colaboradores-3",
    "equipe": "quem-e-quem",
}

CRN = r"(CRN[- ]?[\d/ ]+)"


def fetch(slug):
    req = urllib.request.Request(BASE.format(slug), headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode("utf-8"))[0]


def limpa(frag):
    frag = re.sub(r"<br\s*/?>", " ", frag or "")
    frag = re.sub(r"<[^>]+>", "", frag)
    return re.sub(r"\s+", " ", html.unescape(frag)).strip()


def tags(html_txt, tag):
    return re.findall(r"(?s)<%s[^>]*>(.*?)</%s>" % (tag, tag), html_txt)


def crn_de(txt):
    m = re.search(CRN, txt)
    return m.group(1).replace("  ", " ").strip() if m else ""


def nome_de(txt):
    idx = txt.upper().find("CRN")
    base = txt if idx == -1 else txt[:idx]
    return re.sub(r"[\s()\u2013\u2014\-\u00a0]+$", "", base).strip()


def parse_diretoria(html_txt):
    out = []
    for h in tags(html_txt, "h2"):
        t = limpa(h)
        m = re.match(r"^(.+?)\s*\(\s*(CRN[- ]?[\d/ ]+)\s*\)\s*(.*)$", t)
        if m:
            out.append({"cargo": m.group(3).strip(), "nome": m.group(1).strip(), "crn": m.group(2).strip()})
    return out


def parse_comissoes(html_txt):
    blocos = re.split(r"(?s)<h2[^>]*>(.*?)</h2>", html_txt)
    coms = []
    for i in range(1, len(blocos), 2):
        head = limpa(blocos[i])
        body = blocos[i + 1] if i + 1 < len(blocos) else ""
        m = re.match(r"(Comiss[ãa]o de .*?)\s*\(([^)]+)\)\s*$", head, re.I)
        if not m:
            continue
        membros, coord = [], None
        for p in tags(body, "p"):
            txt, raw = limpa(p), p
            if "CRN" not in txt:
                continue
            nome, crn = nome_de(txt), crn_de(txt)
            if not nome:
                continue
            membros.append({"nome": nome, "crn": crn})
            if re.search(r"Coordenador", raw, re.I):
                coord = nome
        coms.append({"nome": m.group(1).strip(), "sigla": m.group(2).strip(), "coordenador": coord, "membros": membros})
    return coms


def parse_conselheiros(html_txt):
    efet, sup = [], []
    blocos = re.split(r"(?s)<h2[^>]*>(.*?)</h2>", html_txt)
    for i in range(1, len(blocos), 2):
        head = limpa(blocos[i]).lower()
        body = blocos[i + 1] if i + 1 < len(blocos) else ""
        nomes = []
        for h in tags(body, "h3"):
            t = limpa(h)
            if "CRN" in t:
                nome, crn = nome_de(t), crn_de(t)
                if nome:
                    nomes.append({"nome": nome, "crn": crn})
        if "suplente" in head:
            sup += nomes
        else:
            efet += nomes
    return {"efetivos": efet, "suplentes": sup}


def parse_nomes_h3(html_txt):
    out = []
    for h in tags(html_txt, "h3"):
        t = limpa(h)
        if "CRN" in t:
            nome, crn = nome_de(t), crn_de(t)
            if nome:
                out.append({"nome": nome, "crn": crn})
    return out


def parse_equipe(html_txt):
    out = []
    for p in tags(html_txt, "p"):
        area = " ".join(limpa(s) for s in re.findall(r"(?s)<strong[^>]*>(.*?)</strong>", p)).strip()
        email_m = re.search(r"[\w.+-]+@[\w.-]+", p)
        email = email_m.group(0) if email_m else ""
        sem = re.sub(r"(?s)<strong[^>]*>.*?</strong>", " ", p)
        resp = limpa(sem).replace(email, "")
        resp = re.sub(r"\(?\d{2}\)?\s*\d{4,5}[- ]?\d{4}", "", resp).strip(" |,;-")
        if area or email:
            out.append({"area": area, "responsavel": resp, "email": email})
    return out


def main():
    idx = {"fonte": "https://cfn.org.br (WordPress REST)", "gerado_por": "gerar-indice-institucional.py", "paginas": {}}
    htmls = {}
    for chave, slug in PAGINAS.items():
        p = fetch(slug)
        htmls[chave] = p["content"]["rendered"]
        idx["paginas"][chave] = p["link"]

    idx["diretoria"] = parse_diretoria(htmls["diretoria"])
    idx["comissoes"] = parse_comissoes(htmls["comissoes"])
    idx["conselheiros"] = parse_conselheiros(htmls["conselheiros"])
    idx["colaboradores"] = parse_nomes_h3(htmls["colaboradores"])
    idx["equipe"] = parse_equipe(htmls["equipe"])

    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(idx, f, ensure_ascii=False, indent=1)

    print("[OK] %s" % OUT)
    print("  diretoria: %d | comissoes: %d | efetivos: %d | suplentes: %d | colaboradores: %d | equipe: %d" % (
        len(idx["diretoria"]), len(idx["comissoes"]),
        len(idx["conselheiros"]["efetivos"]), len(idx["conselheiros"]["suplentes"]),
        len(idx["colaboradores"]), len(idx["equipe"])))


if __name__ == "__main__":
    main()
