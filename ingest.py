#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Banco de questões para concursos.

Lê PDFs de prova + gabarito (por exemplo, baixados do PCI Concursos), extrai as
questões, cruza com o gabarito, classifica por área/subárea e mescla tudo em
banco.json (e banco.js, que a interface carrega).

Uso rápido:
  python ingest.py add-all provas/                 # cada subpasta = 1 prova (prova.pdf + gabarito.pdf)
  python ingest.py add --prova p.pdf --gabarito g.pdf --banca FGV --ano 2021
  python ingest.py mesclar revisadas.json          # junta questões corrigidas à mão
  python ingest.py reclassificar                   # depois de editar areas.json
  python ingest.py stats

Requisitos: Python 3.9+ e o utilitário pdftotext (pacote poppler-utils), ou `pip install pypdf`.
"""
import argparse
import hashlib
import json
import re
import shutil
import subprocess
import sys
import unicodedata
from datetime import datetime, timezone
from pathlib import Path

AQUI = Path(__file__).resolve().parent
BANCO_PADRAO = AQUI / "banco.json"
AREAS_JSON = AQUI / "areas.json"

BANCAS = {
    "cebraspe": "CEBRASPE", "cespe": "CEBRASPE", "fgv": "FGV", "fcc": "FCC", "vunesp": "VUNESP",
    "ibfc": "IBFC", "consulplan": "CONSULPLAN", "idecan": "IDECAN", "quadrix": "QUADRIX",
    "fundatec": "FUNDATEC", "aocp": "AOCP", "iades": "IADES", "funcab": "FUNCAB",
    "cesgranrio": "CESGRANRIO", "fumarc": "FUMARC", "objetiva": "OBJETIVA", "legalle": "LEGALLE",
    "selecon": "SELECON", "ibam": "IBAM", "fepese": "FEPESE", "ibade": "IBADE", "cetro": "CETRO",
    "esaf": "ESAF", "nucepe": "NUCEPE", "avalia": "AVALIA", "instituto access": "ACCESS",
}


# --------------------------------------------------------------------------- utilidades
def norm(s):
    s = unicodedata.normalize("NFD", str(s).lower())
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return re.sub(r"\s+", " ", s).strip()


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", norm(s)).strip("-")


def agora():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def ler_pdf(caminho, minimo=200):
    caminho = str(caminho)
    if shutil.which("pdftotext"):
        r = subprocess.run(["pdftotext", "-enc", "UTF-8", caminho, "-"], capture_output=True, text=True)
        if r.returncode != 0:
            raise RuntimeError(f"pdftotext falhou em {caminho}: {r.stderr.strip()}")
        texto = r.stdout
    else:
        try:
            import pypdf
        except ImportError:
            sys.exit("Instale o pdftotext (poppler-utils) ou rode: pip install pypdf")
        texto = "\n".join((p.extract_text() or "") for p in pypdf.PdfReader(caminho).pages)
    if len(re.sub(r"\s+", "", texto)) < minimo:
        raise RuntimeError(
            f"{Path(caminho).name} parece ser um PDF escaneado (sem texto). "
            "Rode OCR antes, por exemplo: ocrmypdf entrada.pdf saida.pdf"
        )
    return texto


# --------------------------------------------------------------------------- taxonomia
def carregar_taxonomia():
    bruto = json.loads(AREAS_JSON.read_text(encoding="utf-8"))["areas"]
    tax = {}
    for aid, a in bruto.items():
        subs = {}
        for sid, s in a.get("subareas", {}).items():
            subs[sid] = {"nome": s["nome"], "palavras": [norm(p) for p in s.get("palavras", [])]}
        tax[aid] = {
            "nome": a["nome"],
            "titulos": [norm(t) for t in a.get("titulos", [])],
            "palavras": [norm(p) for p in a.get("palavras", [])],
            "subareas": subs,
        }
    return tax


def areas_para_banco(tax):
    out = {aid: {"nome": a["nome"], "subareas": {sid: s["nome"] for sid, s in a["subareas"].items()}}
           for aid, a in tax.items()}
    out["nao_classificada"] = {"nome": "Não classificada", "subareas": {}}
    return out


def area_do_cabecalho(linha, tax):
    """Se a linha for um cabeçalho de disciplina (ex.: 'LÍNGUA PORTUGUESA'), devolve a área."""
    t = linha.strip()
    if not t or len(t) > 70 or t != t.upper() or not re.search(r"[A-ZÀ-Ý]{4}", t):
        return None
    n = re.sub(r"[^a-z0-9 ]+", " ", norm(t))
    n = re.sub(r"\s+", " ", n).strip()
    melhor = None
    for aid, a in tax.items():
        for titulo in a["titulos"]:
            if n == titulo or n.endswith(" " + titulo) or n.startswith(titulo + " "):
                if melhor is None or len(titulo) > melhor[1]:
                    melhor = (aid, len(titulo))
    return melhor[0] if melhor else None


def classificar_texto(texto, tax):
    """Classifica por palavras-chave. Devolve (area, subarea, pontuacao)."""
    t = norm(texto)
    melhor = (None, None, 0.0)
    for aid, a in tax.items():
        base = sum(t.count(p) for p in a["palavras"])
        sub_melhor = (None, 0)
        for sid, s in a["subareas"].items():
            pts = sum(t.count(p) for p in s["palavras"])
            if pts > sub_melhor[1]:
                sub_melhor = (sid, pts)
        total = base + sub_melhor[1]
        if total > melhor[2]:
            melhor = (aid, sub_melhor[0], float(total))
    return melhor


def classificar_questao(q, tax):
    corpo = q["enunciado"] + " " + (q.get("texto_apoio") or "")
    alts = " ".join(q["alternativas"].values())
    area, sub, pts = classificar_texto(corpo + " " + alts, tax)
    if pts < 1:
        return "nao_classificada", None
    return area, sub


# --------------------------------------------------------------------------- extração
RE_ALT = re.compile(r"^\s*(?:\(([A-Ea-e])\)|([A-Ea-e])\s*[\)\.\-–])\s*(.*)$")
RE_QUEST_A = re.compile(r"^\s*QUEST[ÃA]O\s+(\d{1,3})\b", re.I)
RE_QUEST_B = re.compile(r"^\s*(\d{1,3})\s*[\.\)\-–]\s*(\S.*)?$")
RE_FAIXA = re.compile(r"quest[õo]es?\s*(?:de\s*)?(\d{1,3})\s*(?:a|ao|à|e|até)\s*(\d{1,3})", re.I)
RE_APOIO_PALAVRA = re.compile(r"\b(texto|textos|leia|leitura|consider|respond|base)", re.I)
RE_RUIDO = [
    re.compile(r"^(p[áa]gina|p[áa]g\.?)\s*\d+(\s*(de|/)\s*\d+)?$", re.I),
    re.compile(r"^\d+\s*(de|/)\s*\d+$"),
    re.compile(r"pciconcursos", re.I),
]


def limpar(texto):
    linhas = [l.rstrip() for l in texto.replace("\f", "\n").split("\n")]
    contagem = {}
    for l in linhas:
        k = l.strip()
        if len(k) >= 8:
            contagem[k] = contagem.get(k, 0) + 1
    out = []
    for l in linhas:
        k = l.strip()
        if any(r.search(k) for r in RE_RUIDO):
            continue
        if contagem.get(k, 0) >= 4 and not RE_ALT.match(k) and not RE_QUEST_A.match(k):
            continue  # cabeçalho/rodapé repetido em várias páginas
        out.append(l)
    return out


def juntar(linhas):
    """Junta linhas em parágrafos, refazendo palavras hifenizadas na quebra de linha."""
    paragrafos, atual = [], ""
    for l in linhas:
        l = l.strip()
        if not l:
            if atual:
                paragrafos.append(atual)
                atual = ""
            continue
        if atual.endswith("-") and l[:1].islower():
            atual = atual[:-1] + l
        else:
            atual = (atual + " " + l).strip()
    if atual:
        paragrafos.append(atual)
    return "\n\n".join(paragrafos)


def dividir_em_blocos(linhas, tax):
    """Devolve (preambulo, blocos). Cada bloco = dict(numero, linhas, secao)."""
    preambulo, blocos = [], []
    esperado, secao = 1, None
    atual = None
    avisos = []
    for l in linhas:
        area_cab = area_do_cabecalho(l, tax)
        if area_cab:
            secao = area_cab
            continue
        m = RE_QUEST_A.match(l)
        n = None
        resto = ""
        if m:
            n = int(m.group(1))
            if atual is None and n != esperado and n not in (esperado, 1):
                n = None
            elif atual is not None and not (esperado <= n <= esperado + 3):
                n = None
            if n is not None and n > esperado:
                avisos.append(f"questões {esperado}–{n - 1} não encontradas no PDF (salto de numeração)")
        else:
            m = RE_QUEST_B.match(l)
            if m and int(m.group(1)) == esperado:
                n = esperado
                resto = m.group(2) or ""
        if n is not None:
            atual = {"numero": n, "linhas": [resto] if resto else [], "secao": secao}
            blocos.append(atual)
            esperado = n + 1
        elif atual is None:
            preambulo.append(l)
        else:
            atual["linhas"].append(l)
    return preambulo, blocos, avisos


def achar_apoio(linhas, a_partir=0):
    """Procura o início de um texto de apoio ('Leia o texto ... questões 5 a 8')."""
    for j in range(a_partir, len(linhas)):
        m = RE_FAIXA.search(linhas[j])
        if m and RE_APOIO_PALAVRA.search(linhas[j]):
            return j, (int(m.group(1)), int(m.group(2)))
    return None, None


def parse_bloco(bloco):
    """Devolve (questao_parcial|None, motivo, apoio_cortado|None)."""
    linhas = bloco["linhas"]
    cands = []
    for i, l in enumerate(linhas):
        m = RE_ALT.match(l)
        if m:
            letra = (m.group(1) or m.group(2)).upper()
            cands.append((i, letra, m.group(3)))
    seq = None
    for k in range(len(cands) - 1, -1, -1):
        if cands[k][1] != "A":
            continue
        achada, pos = [cands[k]], k
        for letra in "BCDE":
            prox = next((c for c in cands[pos + 1:] if c[1] == letra), None)
            if prox is None:
                break
            achada.append(prox)
            pos = cands.index(prox)
        if len(achada) >= 4:
            seq = achada
            break
    apoio = None
    if seq is None:
        corpo = linhas
        j, faixa = achar_apoio(corpo)
        if j is not None:
            apoio = (faixa, corpo[j:])
            corpo = corpo[:j]
        enun = juntar(corpo)
        return {"numero": bloco["numero"], "enunciado": enun, "alternativas": None, "secao": bloco["secao"]}, None, apoio
    enun = juntar(linhas[: seq[0][0]])
    fim = len(linhas)
    ultima = seq[-1][0]
    j, faixa = achar_apoio(linhas, ultima)
    if j is not None:
        apoio = (faixa, linhas[j:])
        fim = j
    alts = {}
    for idx, (i, letra, resto) in enumerate(seq):
        f = seq[idx + 1][0] if idx + 1 < len(seq) else fim
        alts[letra] = juntar([resto] + linhas[i + 1: f]).replace("\n\n", " ")
    return {"numero": bloco["numero"], "enunciado": enun, "alternativas": alts, "secao": bloco["secao"]}, None, apoio


# --------------------------------------------------------------------------- gabarito
RESPOSTAS = {"A", "B", "C", "D", "E"}


def _resposta(tok):
    if tok in RESPOSTAS:
        return tok
    u = tok.upper()
    if u in ("ANULADA", "ANULADO", "ANULADAS", "ANUL"):
        return "ANULADA"
    if tok == "CERTO":
        return "C"
    if tok == "ERRADO":
        return "E"
    return None


def parse_gabarito(texto):
    """Devolve (dict numero->resposta, lista de números com respostas conflitantes)."""
    toks = re.findall(r"[A-Za-zÀ-ÿ]+|\d+", texto)
    itens = []
    for t in toks:
        if t.isdigit():
            itens.append(("n", int(t)))
        else:
            r = _resposta(t)
            itens.append(("r", r) if r else ("x", t))
    pares, i, n = [], 0, len(itens)
    while i < n:
        if itens[i][0] != "n":
            i += 1
            continue
        j = i
        while j + 1 < n and itens[j + 1][0] == "n" and itens[j + 1][1] == itens[j][1] + 1:
            j += 1
        tam = j - i + 1
        k = j + 1
        while k < n and itens[k][0] == "x" and k - j <= 3:  # rótulos como "Gabarito" entre as linhas
            k += 1
        seguintes = itens[k: k + tam]
        if tam >= 3 and len(seguintes) == tam and all(s[0] == "r" for s in seguintes):
            for a, b in zip(itens[i: j + 1], seguintes):
                pares.append((a[1], b[1]))
            i = k + tam
            continue
        if j + 1 < n and itens[j + 1][0] == "r":
            pares.append((itens[j][1], itens[j + 1][1]))
            i = j + 2
            continue
        i = j + 1
    gab, conflitos = {}, set()
    for num, resp in pares:
        if not 1 <= num <= 300:
            continue
        if num in gab and gab[num] != resp:
            conflitos.add(num)
        gab.setdefault(num, resp)
    return gab, sorted(conflitos)


# --------------------------------------------------------------------------- montagem
def id_questao(enunciado, alternativas):
    base = norm(enunciado)[:300] + "|" + "|".join(norm(alternativas[k])[:80] for k in sorted(alternativas))
    return "q_" + hashlib.sha1(base.encode("utf-8")).hexdigest()[:12]


def inferir_meta(nome):
    s = norm(re.sub(r"[_\-]+", " ", nome))
    ano = re.search(r"\b(19|20)\d{2}\b", s)
    banca = None
    for chave in sorted(BANCAS, key=len, reverse=True):
        if re.search(rf"\b{re.escape(chave)}\b", s):
            banca = BANCAS[chave]
            break
    return {"ano": int(ano.group(0)) if ano else None, "banca": banca}


def processar_prova(pdf_prova, pdf_gabarito, meta, tax, area_forcada=None):
    texto = ler_pdf(pdf_prova)
    linhas = limpar(texto)
    preambulo, blocos, avisos = dividir_em_blocos(linhas, tax)
    if not blocos:
        raise RuntimeError("Nenhuma questão encontrada. O PDF tem um formato diferente do esperado.")

    if pdf_gabarito:
        gab, conflitos = parse_gabarito(ler_pdf(pdf_gabarito, minimo=15))
    else:
        pos = re.search(r"\n\s*GABARITO[^\n]*\n", texto, re.I)
        gab, conflitos = parse_gabarito(texto[pos.end():]) if pos else ({}, [])
        if not gab:
            avisos.append("sem gabarito: informe --gabarito")

    apoios = {}
    j, faixa = achar_apoio(preambulo)
    if j is not None:
        txt = juntar(preambulo[j:])
        for n in range(faixa[0], faixa[1] + 1):
            apoios[n] = txt

    aceitas, revisar = [], []
    for bloco in blocos:
        q, _, apoio_cortado = parse_bloco(bloco)
        if apoio_cortado:
            faixa, ls = apoio_cortado
            txt = juntar(ls)
            for n in range(faixa[0], faixa[1] + 1):
                apoios[n] = txt
        num = q["numero"]
        resp = gab.get(num)
        problemas = []
        if num in conflitos:
            problemas.append("gabarito com respostas conflitantes (preliminar x definitivo?)")
        if resp is None and num not in conflitos:
            problemas.append("sem gabarito")
        if q["alternativas"] is None:
            if resp in ("C", "E"):
                q["alternativas"] = {"C": "Certo", "E": "Errado"}
                q["tipo"] = "certo_errado"
            else:
                problemas.append("alternativas não identificadas")
        else:
            q["tipo"] = "multipla_escolha"
            if resp not in (None, "ANULADA") and resp not in q["alternativas"]:
                problemas.append(f"gabarito '{resp}' não existe nas alternativas")
        if len(q["enunciado"]) < 10:
            problemas.append("enunciado vazio ou muito curto")
        q["_resp"], q["_problemas"] = resp, problemas
        (revisar if problemas else aceitas).append(q)

    questoes = []
    for q in aceitas:
        d = {
            "numero": q["numero"],
            "enunciado": q["enunciado"],
            "alternativas": q["alternativas"],
            "gabarito": None if q["_resp"] == "ANULADA" else q["_resp"],
            "anulada": q["_resp"] == "ANULADA",
            "tipo": q["tipo"],
        }
        if apoios.get(q["numero"]):
            d["texto_apoio"] = apoios[q["numero"]]
        if area_forcada:
            area, sub, origem = area_forcada, None, "manual"
            _, sub = classificar_questao(d, tax)
            sub = sub if _ == area_forcada else None
        elif q["secao"] and q["secao"] != "especificos":
            area, origem = q["secao"], "cabecalho"
            a2, s2, pts = classificar_texto(d["enunciado"] + " " + " ".join(d["alternativas"].values()), tax)
            sub = s2 if a2 == area else None
        else:
            area, sub = classificar_questao(d, tax)
            origem = "palavras"
            if area == "nao_classificada" and q["secao"] == "especificos":
                area = "especificos"
        d["area"], d["subarea"], d["area_origem"] = area, sub, origem
        questoes.append(d)

    revisar_out = [{
        "numero": q["numero"], "problemas": q["_problemas"], "gabarito_lido": q["_resp"],
        "enunciado": q["enunciado"], "alternativas": q["alternativas"],
    } for q in revisar]
    return questoes, revisar_out, avisos


# --------------------------------------------------------------------------- banco
def carregar_banco(caminho, tax):
    caminho = Path(caminho)
    if caminho.exists():
        return json.loads(caminho.read_text(encoding="utf-8"))
    return {"versao": 1, "atualizado_em": agora(), "areas": areas_para_banco(tax), "provas": [], "questoes": []}


def salvar_banco(banco, caminho, tax):
    caminho = Path(caminho)
    banco["versao"] = 1
    banco["atualizado_em"] = agora()
    banco["areas"] = areas_para_banco(tax)
    banco["provas"].sort(key=lambda p: p["id"])
    banco["questoes"].sort(key=lambda q: (q["prova_id"], q["numero"]))
    caminho.write_text(json.dumps(banco, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    js = caminho.with_suffix(".js")
    js.write_text("window.BANCO_INICIAL = " + json.dumps(banco, ensure_ascii=False) + ";\n", encoding="utf-8")
    (caminho.parent / "areas.js").write_text(
        "window.TAXONOMIA = " + json.dumps(json.loads(AREAS_JSON.read_text(encoding="utf-8")), ensure_ascii=False) + ";\n",
        encoding="utf-8")


def mesclar_questoes(banco, prova, questoes):
    """Adiciona/atualiza a prova e as questões. Devolve (novas, repetidas)."""
    ids = {q["id"]: q for q in banco["questoes"]}
    novas = repetidas = 0
    for q in questoes:
        q = dict(q)
        q["prova_id"] = prova["id"]
        q["id"] = q.get("id") or id_questao(q["enunciado"], q["alternativas"])
        if q["id"] in ids:
            ex = ids[q["id"]]
            fontes = ex.setdefault("fontes", [ex["prova_id"]])
            if prova["id"] not in fontes:
                fontes.append(prova["id"])
            repetidas += 1
        else:
            ids[q["id"]] = q
            banco["questoes"].append(q)
            novas += 1
    existentes = {p["id"]: p for p in banco["provas"]}
    prova["n_questoes"] = sum(1 for q in banco["questoes"] if q["prova_id"] == prova["id"])
    if not prova["n_questoes"]:
        return novas, repetidas  # só duplicadas: não cria prova vazia
    existentes[prova["id"]] = {**existentes.get(prova["id"], {}), **{k: v for k, v in prova.items() if v is not None}}
    banco["provas"] = list(existentes.values())
    return novas, repetidas


# --------------------------------------------------------------------------- comandos
def meta_da_pasta(pasta, args):
    meta = {"titulo": pasta.name.replace("-", " ").replace("_", " ")}
    meta.update({k: v for k, v in inferir_meta(pasta.name).items() if v})
    mj = pasta / "meta.json"
    if mj.exists():
        meta.update(json.loads(mj.read_text(encoding="utf-8")))
    return meta


def executar_prova(banco, tax, pdf_prova, pdf_gab, meta, area, pasta_revisar):
    prova_id = meta.get("id") or slug(meta.get("titulo") or Path(pdf_prova).stem)
    print(f"\n▶ {prova_id}")
    try:
        questoes, revisar, avisos = processar_prova(pdf_prova, pdf_gab, meta, tax, area)
    except RuntimeError as e:
        print(f"  ✗ {e}")
        return False
    prova = {"id": prova_id, "titulo": meta.get("titulo"), "banca": meta.get("banca"), "orgao": meta.get("orgao"),
             "cargo": meta.get("cargo"), "ano": meta.get("ano"), "fonte": meta.get("fonte") or Path(pdf_prova).name}
    novas, repetidas = mesclar_questoes(banco, prova, questoes)
    anuladas = sum(1 for q in questoes if q["anulada"])
    print(f"  questões aceitas: {len(questoes)} (novas {novas}, já existentes {repetidas}, anuladas {anuladas})")
    for a in avisos:
        print(f"  ! {a}")
    if revisar:
        pasta_revisar.mkdir(exist_ok=True)
        alvo = pasta_revisar / f"{prova_id}.json"
        alvo.write_text(json.dumps(revisar, ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"  ! {len(revisar)} questões para revisar manualmente → {alvo.relative_to(AQUI) if alvo.is_relative_to(AQUI) else alvo}")
        for r in revisar[:8]:
            print(f"      Q{r['numero']}: {'; '.join(r['problemas'])}")
    return True


def cmd_add(args):
    tax = carregar_taxonomia()
    banco = carregar_banco(args.banco, tax)
    meta = {"titulo": args.titulo or Path(args.prova).stem, "id": args.id}
    meta.update(inferir_meta(Path(args.prova).stem))
    for k in ("banca", "orgao", "cargo", "ano"):
        v = getattr(args, k)
        if v:
            meta[k] = v
    ok = executar_prova(banco, tax, args.prova, args.gabarito, meta, args.area, AQUI / "revisar")
    if ok:
        salvar_banco(banco, args.banco, tax)
        print(f"\nBanco salvo: {len(banco['questoes'])} questões em {args.banco}")


def cmd_add_all(args):
    tax = carregar_taxonomia()
    banco = carregar_banco(args.banco, tax)
    raiz = Path(args.pasta)
    feitas = 0
    for pasta in sorted(p for p in raiz.iterdir() if p.is_dir()):
        pdfs = sorted(pasta.glob("*.pdf")) + sorted(pasta.glob("*.PDF"))
        gabs = [p for p in pdfs if re.search(r"\bgab", norm(re.sub(r"[_\-.]", " ", p.stem)))]
        provas = [p for p in pdfs if p not in gabs]
        if not provas:
            print(f"\n▶ {pasta.name}\n  ✗ nenhum PDF de prova encontrado")
            continue
        meta_base = meta_da_pasta(pasta, args)
        for p in provas:
            meta = dict(meta_base)
            if len(provas) > 1:
                meta["titulo"] = f"{meta['titulo']} {p.stem}"
            if executar_prova(banco, tax, p, gabs[0] if gabs else None, meta, None, AQUI / "revisar"):
                feitas += 1
    salvar_banco(banco, args.banco, tax)
    print(f"\nProvas processadas: {feitas}. Banco: {len(banco['questoes'])} questões em {args.banco}")


def cmd_mesclar(args):
    tax = carregar_taxonomia()
    banco = carregar_banco(args.banco, tax)
    dados = json.loads(Path(args.arquivo).read_text(encoding="utf-8"))
    prova = {"id": args.prova_id, "titulo": args.titulo or args.prova_id, "banca": args.banca, "ano": args.ano,
             "orgao": args.orgao, "cargo": args.cargo, "fonte": Path(args.arquivo).name}
    validas = []
    for q in dados:
        if not q.get("alternativas") or not (q.get("gabarito") or q.get("anulada")):
            print(f"  ! Q{q.get('numero')} ignorada: faltam alternativas ou gabarito")
            continue
        q.setdefault("tipo", "multipla_escolha")
        q.setdefault("anulada", False)
        if not q.get("area"):
            q["area"], q["subarea"] = classificar_questao(q, tax)
            q["area_origem"] = "palavras"
        validas.append({k: v for k, v in q.items() if k not in ("problemas", "gabarito_lido")})
    novas, rep = mesclar_questoes(banco, prova, validas)
    salvar_banco(banco, args.banco, tax)
    print(f"Mescladas: {novas} novas, {rep} já existentes. Total: {len(banco['questoes'])}.")


def cmd_importar_banco(args):
    """Mescla um banco exportado pelo app (Banco > Exportar banco) ao banco.json do projeto."""
    tax = carregar_taxonomia()
    banco = carregar_banco(args.banco, tax)
    dados = json.loads(Path(args.arquivo).read_text(encoding="utf-8"))
    provas = {p["id"]: p for p in dados.get("provas", [])}
    total_novas = 0
    por_prova = {}
    for q in dados.get("questoes", []):
        if q.get("alternativas") and (q.get("gabarito") or q.get("anulada")):
            por_prova.setdefault(q["prova_id"], []).append(q)
    for pid, qs in por_prova.items():
        prova = dict(provas.get(pid) or {"id": pid, "titulo": pid})
        novas, _ = mesclar_questoes(banco, prova, qs)
        total_novas += novas
    salvar_banco(banco, args.banco, tax)
    print(f"Importadas {total_novas} questões novas. Total: {len(banco['questoes'])}.")


def cmd_reclassificar(args):
    tax = carregar_taxonomia()
    banco = carregar_banco(args.banco, tax)
    mudou = 0
    for q in banco["questoes"]:
        if q.get("area_origem", "palavras") != "palavras":
            continue
        area, sub = classificar_questao(q, tax)
        if (area, sub) != (q.get("area"), q.get("subarea")):
            q["area"], q["subarea"] = area, sub
            mudou += 1
    salvar_banco(banco, args.banco, tax)
    print(f"Reclassificadas: {mudou} de {len(banco['questoes'])} questões.")


def cmd_stats(args):
    tax = carregar_taxonomia()
    banco = carregar_banco(args.banco, tax)
    print(f"{len(banco['questoes'])} questões em {len(banco['provas'])} provas (atualizado em {banco['atualizado_em']})")
    cont = {}
    for q in banco["questoes"]:
        chave = (q["area"], q.get("subarea") or "-")
        cont[chave] = cont.get(chave, 0) + 1
    por_area = {}
    for (a, s), n in cont.items():
        por_area.setdefault(a, []).append((s, n))
    for a, itens in sorted(por_area.items(), key=lambda kv: -sum(n for _, n in kv[1])):
        nome = banco["areas"].get(a, {}).get("nome", a)
        print(f"  {nome}: {sum(n for _, n in itens)}")
        for s, n in sorted(itens, key=lambda x: -x[1]):
            if s != "-":
                print(f"      {banco['areas'].get(a, {}).get('subareas', {}).get(s, s)}: {n}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--banco", default=str(BANCO_PADRAO), help="caminho do banco.json")
    sub = ap.add_subparsers(dest="cmd", required=True)

    a = sub.add_parser("add", help="processa uma prova (PDF) e seu gabarito")
    a.add_argument("--prova", required=True)
    a.add_argument("--gabarito")
    a.add_argument("--id")
    a.add_argument("--titulo")
    a.add_argument("--banca")
    a.add_argument("--orgao")
    a.add_argument("--cargo")
    a.add_argument("--ano", type=int)
    a.add_argument("--area", help="força uma área para todas as questões (ex.: portugues)")
    a.set_defaults(f=cmd_add)

    b = sub.add_parser("add-all", help="processa todas as subpastas de uma pasta (cada uma = 1 prova)")
    b.add_argument("pasta")
    b.set_defaults(f=cmd_add_all)

    c = sub.add_parser("mesclar", help="mescla um JSON de questões revisadas à mão")
    c.add_argument("arquivo")
    c.add_argument("--prova-id", required=True)
    c.add_argument("--titulo")
    c.add_argument("--banca")
    c.add_argument("--orgao")
    c.add_argument("--cargo")
    c.add_argument("--ano", type=int)
    c.set_defaults(f=cmd_mesclar)

    f = sub.add_parser("importar-banco", help="mescla um banco exportado pelo app ao banco.json")
    f.add_argument("arquivo")
    f.set_defaults(f=cmd_importar_banco)

    d = sub.add_parser("reclassificar", help="reaplica areas.json às questões classificadas por palavras-chave")
    d.set_defaults(f=cmd_reclassificar)
    e = sub.add_parser("stats", help="resumo do banco")
    e.set_defaults(f=cmd_stats)

    args = ap.parse_args()
    args.f(args)


if __name__ == "__main__":
    main()
