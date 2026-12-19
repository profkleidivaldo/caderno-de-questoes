# Caderno de questões

Banco de questões para concursos em JSON + quiz com diagnóstico de facilidades e dificuldades. Site 100% estático.

## Publicar no GitHub Pages

1. Crie um repositório e envie todos os arquivos desta pasta (inclui `.nojekyll`).
2. Em **Settings > Pages**, escolha **Deploy from a branch**, branch `main`, pasta `/ (root)`.
3. O site fica em `https://SEU-USUARIO.github.io/NOME-DO-REPOSITORIO/`.

Atenção: se o repositório for público, as questões do `banco.json` ficam públicas. Pages em repositório privado exige plano pago do GitHub.
O histórico de respostas e as provas adicionadas pela interface ficam salvos no navegador de quem usa, não no repositório.

## Leitura com IA (Groq, plano gratuito)

Quando a leitura automática não identifica bem as questões e alternativas, use a IA:

- **Na interface:** aba Adicionar > "Leitura com IA". Cole a chave gratuita de console.groq.com/keys (ela fica só no seu navegador), escolha o modelo e clique em "Ler com IA". Você revisa tudo antes de salvar.
- **Na linha de comando:** defina `GROQ_API_KEY` e rode `python ingest.py add-all provas/ --ia auto` (usa IA só nas provas em que a leitura automática vai mal) ou `--ia sempre`.
- **No GitHub Actions:** crie o segredo `GROQ_API_KEY` no repositório e o workflow passa a usar `--ia auto`.

Como funciona: o texto da prova é cortado em trechos de cerca de 5 mil caracteres, começando em início de questão; cada trecho vai à IA, que devolve JSON com questões, alternativas, textos de apoio e área. As chamadas são espaçadas (30 s por padrão) e o erro 429 espera e tenta de novo. Se o limite diário acabar, o que já foi lido vai para a revisão. O gabarito só passa pela IA se a leitura normal achar menos da metade das respostas.

O plano gratuito é pequeno e muda com o tempo (tokens por minuto, chamadas por dia, tokens por dia, por modelo): confira em console.groq.com/docs/rate-limits e ajuste "segundos entre chamadas". Uma prova de 40 questões usa cerca de 8 a 10 chamadas.

Observações: dentro da pré-visualização do Claude o navegador bloqueia conexões externas, então a leitura com IA só funciona na versão hospedada (GitHub Pages), abrindo o `index.html` localmente ou pelo `ingest.py`. O texto da prova é enviado à Groq. A IA pode errar ou inventar: por isso existe a tela de revisão.

## Duas formas de adicionar provas

- **Pela interface (aba Adicionar):** escolha o PDF da prova e o do gabarito (ou cole o texto), revise as questões e salve. Também dá para digitar uma questão. Tudo é lido no navegador. Para levar ao repositório: Banco > Exportar banco, salve como `exportado.json` e rode `python ingest.py importar-banco exportado.json`.
- **Pela linha de comando / GitHub Actions:** coloque cada prova em `provas/<nome>/` com `prova.pdf` e `gabarito.pdf`; o workflow `.github/workflows/atualizar-banco.yml` roda o `ingest.py` e atualiza `banco.json` e `banco.js` sozinho.

Banco de questões para concursos em JSON + quiz com diagnóstico de facilidades e dificuldades.

## Fluxo

1. **Baixe a prova e o gabarito** no PCI Concursos (a página de download tem verificação de segurança, então este passo é manual).
   Guarde cada prova em uma subpasta, com os dois PDFs (o nome do gabarito deve conter "gabarito"):

       provas/
         analista-judiciario-enfermeiro-tj-ro-fgv-2021/
           prova.pdf
           gabarito-definitivo.pdf
           meta.json        (opcional: {"banca":"FGV","orgao":"TJ/RO","cargo":"Enfermeiro","ano":2021})

   Banca e ano são deduzidos do nome da pasta quando possível.

2. **Gere/atualize o banco**:

       python ingest.py add-all provas/

   Cria `banco.json` (a fonte de verdade) e `banco.js` (o que a interface carrega). Rodar de novo só acrescenta o que é novo.
   Cada questão tem id estável (hash do texto), então o histórico de respostas continua valendo.

3. **Abra `index.html`** no navegador. Para atualizar o banco no app, use Banco > Atualizar (escolha o `banco.json`).

## Requisitos

Python 3.9+ e `pdftotext` (pacote poppler-utils; no Windows, via Poppler) ou `pip install pypdf`.

## O que o extrator faz e não faz

- Detecta questões numeradas ("QUESTÃO 01" ou "1."), alternativas (A)–(E), textos de apoio ("Leia o texto... questões 5 a 8"),
  cabeçalhos de disciplina em maiúsculas (usados para classificar a área) e questões Certo/Errado.
- Lê gabaritos em tabela (linhas ou colunas) e em pares "01 A 02 B". Questões anuladas ficam no banco, mas fora dos quizes.
- Questão sem gabarito, com alternativas não identificadas ou com gabarito conflitante vai para `revisar/<prova>.json`, nunca entra no banco calada.
  Corrija à mão e rode `python ingest.py mesclar revisar/arquivo.json --prova-id <id>`.
- PDFs escaneados (imagem) precisam de OCR antes (`ocrmypdf`). Provas em duas colunas podem embaralhar a ordem do texto: confira o relatório.
- Gabarito preliminar e definitivo no mesmo PDF geram conflito e são enviados para revisão.

## Áreas e subáreas

Edite `areas.json` (títulos de disciplina e palavras-chave) e rode `python ingest.py reclassificar`.
Questões classificadas por cabeçalho da prova não mudam; as classificadas por palavras-chave são recalculadas.

## Como o app mede dificuldade

Domínio = média das últimas 30 respostas de cada área/subárea, com acerto chutado valendo meio ponto.
Com 5 respostas por área (3 por subárea): ≥75% facilidade, 50–75% em evolução, <50% dificuldade.
O "Treino inteligente" sorteia mais as questões que você errou e as áreas fracas, e só repete as acertadas depois de 1, 3, 7, 16 e 35 dias.

## Teste

`exemplo/` tem um gerador de PDFs de prova e gabarito com 27 questões autorais, para testar o pipeline sem depender de nenhuma banca.
Os formatos reais variam bastante entre bancas: rode com algumas provas suas e olhe o relatório de cada uma antes de confiar.

## Arquivos de terceiros

`vendor/` traz o pdf.js 3.11.174 (Apache-2.0, licença em `vendor/PDFJS-LICENSE.txt`), usado para ler PDFs no navegador.
