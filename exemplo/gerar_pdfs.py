#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Gera um simulado de exemplo (questões autorais) em PDF, no formato típico de provas de concurso,
para testar o pipeline sem depender de nenhuma banca. Requer: pip install reportlab"""
from pathlib import Path
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak
from reportlab.lib import colors

SAIDA = Path(__file__).parent / "simulado-exemplo-autoral-2026"
SAIDA.mkdir(exist_ok=True)

TEXTO_APOIO = ("A leitura frequente amplia o vocabulário e a capacidade de argumentação, mas depende de hábito: "
               "quem lê apenas de vez em quando colhe benefícios modestos.")

# (secao, enunciado, [alternativas], gabarito, texto_apoio_antes)
Q = [
 ("LÍNGUA PORTUGUESA", "Assinale a alternativa em que a concordância verbal está de acordo com a norma-padrão.",
  ["Fazem dois anos que ele não nos visita.", "Houveram muitos problemas na reunião.", "Deve haver soluções para esse impasse.",
   "Existe muitas pessoas interessadas no cargo.", "Haviam muitos candidatos na fila."], "C", None),
 ("LÍNGUA PORTUGUESA", "Assinale a alternativa em que o uso do acento grave indicativo de crase está correto.",
  ["Entreguei o documento à ela.", "Ele foi à Brasília na semana passada.", "Chegamos à uma conclusão precipitada.",
   "Ficamos frente à frente com o diretor.", "Refiro-me à resolução publicada ontem."], "E", None),
 ("LÍNGUA PORTUGUESA", "Assinale a alternativa em que a vírgula está empregada corretamente.",
  ["Os candidatos, que chegaram atrasados, não puderam entrar.", "O diretor, anunciou as novas regras.", "Ela disse, que viria à tarde.",
   "Maria e João, foram ao concurso.", "Comprei, canetas, lápis e borrachas."], "A", None),
 ("LÍNGUA PORTUGUESA", "Assinale a alternativa em que a regência verbal está de acordo com a norma-padrão.",
  ["Prefiro mais estudar do que trabalhar.", "Ele chegou no escritório às oito horas.", "Esqueci-me os documentos em casa.",
   "O aluno assistiu ao filme com atenção.", "Prefiro cinema do que teatro."], "D", None),
 ("LÍNGUA PORTUGUESA", "Assinale a alternativa em que todas as palavras estão grafadas corretamente.",
  ["obsecão, mexerico, previlégio", "obssessão, mexerico, privilégio", "obsessão, mexerico, privilégio",
   "obsessão, mecher, privilégio", "obsessão, mexerico, previlégio"], "C", None),
 ("LÍNGUA PORTUGUESA", "Depreende-se do texto que",
  ["a leitura só beneficia quem já tem vocabulário amplo.", "argumentar bem dispensa o hábito de ler.",
   "a leitura ocasional é prejudicial.", "vocabulário e argumentação não se relacionam com a leitura.",
   "os ganhos da leitura dependem da regularidade com que ela é praticada."], "E", ((6, 7), TEXTO_APOIO)),
 ("LÍNGUA PORTUGUESA", "No texto, o conectivo \"mas\" estabelece entre as orações uma relação de",
  ["causa.", "finalidade.", "comparação.", "oposição.", "conclusão."], "D", None),
 ("RACIOCÍNIO LÓGICO", "A negação da proposição \"Todos os candidatos foram aprovados\" é:",
  ["Nenhum candidato foi aprovado.", "Todos os candidatos foram reprovados.", "Algum candidato foi aprovado.",
   "Algum candidato não foi aprovado.", "Existe candidato que foi aprovado."], "D", None),
 ("RACIOCÍNIO LÓGICO", "A proposição condicional \"se p, então q\" é falsa apenas quando",
  ["p é verdadeira e q é falsa.", "p é falsa e q é verdadeira.", "p e q são falsas.", "p e q são verdadeiras.",
   "p é falsa, independentemente de q."], "A", None),
 ("RACIOCÍNIO LÓGICO", "Na sequência 2, 6, 12, 20, 30, o próximo termo é",
  ["36", "40", "42", "44", "48"], "C", None),
 ("RACIOCÍNIO LÓGICO", "Uma urna contém 3 bolas vermelhas e 7 azuis. Ao sortear uma bola ao acaso, a probabilidade de que ela seja vermelha é",
  ["3/7", "7/10", "1/3", "3/10", "1/10"], "D", None),
 ("MATEMÁTICA", "Um produto custava R$ 200,00 e sofreu aumento de 20%, seguido de desconto de 20% sobre o novo preço. O preço final é",
  ["R$ 180,00", "R$ 192,00", "R$ 196,00", "R$ 200,00", "R$ 208,00"], "B", None),
 ("MATEMÁTICA", "Se 5 máquinas iguais produzem 100 peças em 4 horas, o tempo necessário para 10 dessas máquinas produzirem 200 peças é de",
  ["2 horas", "4 horas", "6 horas", "8 horas", "10 horas"], "B", None),
 ("NOÇÕES DE INFORMÁTICA", "No Microsoft Excel, a fórmula =SOMA(A1:A3) retorna",
  ["a média dos valores das células A1, A2 e A3.", "o maior valor entre as células A1, A2 e A3.", "a quantidade de células preenchidas no intervalo.",
   "a concatenação do texto das células A1, A2 e A3.", "a soma dos valores das células A1, A2 e A3."], "E", None),
 ("NOÇÕES DE INFORMÁTICA", "O golpe em que o atacante, passando-se por instituição confiável, induz a vítima a fornecer dados pessoais por meio de mensagens falsas é conhecido como",
  ["ransomware.", "defacement.", "phishing.", "backdoor.", "sniffing."], "C", None),
 ("NOÇÕES DE INFORMÁTICA", "O tipo de backup que copia somente os arquivos criados ou alterados desde o último backup completo, sem desmarcar o atributo de arquivamento, é o",
  ["completo.", "incremental.", "diferencial.", "de espelho.", "sintético."], "C", None),
 ("NOÇÕES DE INFORMÁTICA", "O protocolo utilizado para o envio de mensagens de correio eletrônico entre servidores é o",
  ["IMAP.", "POP3.", "FTP.", "SMTP.", "HTTP."], "D", None),
 ("DIREITO CONSTITUCIONAL", "Segundo a Constituição Federal de 1988, NÃO é fundamento da República Federativa do Brasil",
  ["a soberania.", "a independência nacional.", "a cidadania.", "o pluralismo político.", "a dignidade da pessoa humana."], "B", None),
 ("DIREITO CONSTITUCIONAL", "De acordo com o art. 5º da Constituição Federal, a casa é asilo inviolável do indivíduo. A entrada na casa sem consentimento do morador, por determinação judicial, é permitida",
  ["a qualquer hora do dia ou da noite.", "somente durante a noite.", "apenas em caso de flagrante delito.", "somente durante o dia.", "em nenhuma hipótese."], "D", None),
 ("DIREITO CONSTITUCIONAL", "O habeas corpus é o remédio constitucional destinado a proteger",
  ["o direito líquido e certo não amparado por habeas data.", "o conhecimento de informações relativas à pessoa do impetrante.", "a liberdade de locomoção.",
   "o patrimônio público.", "a ausência de norma regulamentadora de direito constitucional."], "C", None),
 ("DIREITO CONSTITUCIONAL", "O mandato do Presidente da República tem duração de",
  ["quatro anos, vedada a reeleição.", "cinco anos, vedada a reeleição.", "cinco anos, permitida uma reeleição.",
   "seis anos, vedada a reeleição.", "quatro anos, permitida uma reeleição para o período subsequente."], "E", None),
 ("DIREITO CONSTITUCIONAL", "É brasileiro nato",
  ["o estrangeiro naturalizado após dez anos de residência.", "o apátrida residente no Brasil.", "o nascido na República Federativa do Brasil, ainda que de pais estrangeiros, desde que estes não estejam a serviço de seu país.",
   "o originário de país de língua portuguesa com residência de um ano ininterrupto.", "o nascido em Portugal que reside no Brasil há mais de um ano."], "C", None),
 ("DIREITO ADMINISTRATIVO", "Segundo o art. 37 da Constituição Federal, NÃO é princípio expresso da administração pública",
  ["legalidade.", "impessoalidade.", "publicidade.", "eficiência.", "supremacia do interesse público."], "E", None),
 ("DIREITO ADMINISTRATIVO", "O atributo segundo o qual os atos administrativos se presumem de acordo com a lei, até prova em contrário, é a",
  ["presunção de legitimidade.", "imperatividade.", "autoexecutoriedade.", "tipicidade.", "exigibilidade."], "A", None),
 ("DIREITO ADMINISTRATIVO", "Segundo a Lei nº 14.133/2021, NÃO é modalidade de licitação o(a)",
  ["pregão.", "concorrência.", "leilão.", "convite.", "diálogo competitivo."], "D", None),
 ("DIREITO ADMINISTRATIVO", "De acordo com a Lei nº 8.112/1990, a posse deverá ocorrer no prazo de",
  ["quinze dias, contados da nomeação.", "dez dias, contados da publicação do edital.", "trinta dias, contados da publicação do ato de provimento.",
   "sessenta dias, contados da aprovação no concurso.", "noventa dias, contados da homologação."], "C", None),
 ("DIREITO ADMINISTRATIVO", "O poder administrativo que permite à Administração condicionar e restringir o uso e o gozo de bens e liberdades individuais em benefício da coletividade é o poder",
  ["hierárquico.", "disciplinar.", "regulamentar.", "vinculado.", "de polícia."], "E", None),
]


def montar():
    ss = getSampleStyleSheet()
    normal = ParagraphStyle("n", parent=ss["Normal"], fontName="Helvetica", fontSize=10, leading=14, spaceAfter=4)
    quest = ParagraphStyle("q", parent=normal, fontName="Helvetica-Bold", spaceBefore=10)
    sec = ParagraphStyle("s", parent=normal, fontName="Helvetica-Bold", fontSize=13, spaceBefore=14, spaceAfter=8)

    def rodape(c, d):
        c.setFont("Helvetica", 8)
        c.drawString(40, 800, "Simulado de Exemplo - Prova Objetiva - Questões autorais")
        c.drawString(40, 28, f"Página {d.page}")

    el, atual, apoio_pend = [], None, None
    for i, (secao, enun, alts, gab, apoio) in enumerate(Q, 1):
        if apoio:
            apoio_pend = apoio
        if secao != atual:
            el.append(Paragraph(secao, sec))
            atual = secao
        if apoio_pend and i == apoio_pend[0][0]:
            pass
        el.append(Paragraph(f"QUESTÃO {i:02d}", quest))
        el.append(Paragraph(enun, normal))
        for letra, t in zip("ABCDE", alts):
            el.append(Paragraph(f"({letra}) {t}", normal))
        # texto de apoio do PRÓXIMO grupo aparece depois das alternativas desta questão
        prox = Q[i] if i < len(Q) else None
        if prox and prox[4]:
            (a, b), txt = prox[4]
            el.append(Spacer(1, 6))
            el.append(Paragraph(f"Leia o texto a seguir para responder às questões {a} e {b}.", normal))
            el.append(Paragraph(txt, normal))
    SimpleDocTemplate(str(SAIDA / "prova.pdf"), pagesize=A4, topMargin=60, bottomMargin=50).build(
        el, onFirstPage=rodape, onLaterPages=rodape)

    # gabarito em tabela (linhas de números e linhas de respostas)
    el = [Paragraph("GABARITO DEFINITIVO - Simulado de Exemplo", sec), Spacer(1, 8)]
    n = len(Q)
    for ini in range(0, n, 10):
        fim = min(ini + 10, n)
        linhas = [["Questão"] + [str(k) for k in range(ini + 1, fim + 1)], ["Gabarito"] + [Q[k][3] for k in range(ini, fim)]]
        t = Table(linhas)
        t.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.5, colors.grey), ("FONTSIZE", (0, 0), (-1, -1), 10)]))
        el += [t, Spacer(1, 10)]
    SimpleDocTemplate(str(SAIDA / "gabarito.pdf"), pagesize=A4).build(el)
    (SAIDA / "meta.json").write_text(
        '{"titulo": "Simulado de exemplo (questões autorais)", "id": "exemplo-2026", "banca": "Autoral", "ano": 2026, '
        '"cargo": "Analista", "orgao": "Exemplo"}\n', encoding="utf-8")


if __name__ == "__main__":
    montar()
    print("PDFs gerados em", SAIDA)
