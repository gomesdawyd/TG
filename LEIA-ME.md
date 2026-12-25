# TG COPY — Guia

O TG COPY migra mensagens de chats de origem para chats de destino no
Telegram, usando sua própria conta (userbot/MTProto) — sem copiar e colar
mensagem por mensagem, e sem repetir conteúdo já entregue.

## ⚠️ Antes de compartilhar com alguém

A pasta `TG/` guarda o arquivo `.env` (suas chaves de API) e os arquivos
`.session` (o login já feito da sua conta). **Isso equivale à senha da sua
conta do Telegram.** Se for compartilhar o TG COPY com outra pessoa, apague
o conteúdo da pasta `TG/` antes de enviar e explique que cada pessoa precisa
criar as próprias chaves e fazer o próprio login (seção 2 abaixo). Nunca
mande esses arquivos por chat, e-mail ou nuvem compartilhada.

## 1. O que precisa estar instalado

- Qualquer terminal Python no seu dispositivo — Termux, Pydroid 3 (Android),
  ou um terminal comum (Linux/Windows/Mac). O projeto não depende de
  nenhuma plataforma específica.
- Python 3.10 ou mais novo
- Telethon e rich: `pip install -r requirements.txt --break-system-packages`
  (o `--break-system-packages` só é necessário no Termux/Debian modernos;
  inofensivo nos demais sistemas)

## 2. Primeira configuração (uma vez por pessoa/conta)

1. Entre em https://my.telegram.org, faça login com o número de telefone e
   crie um app. Isso gera um **API ID** (número) e um **API HASH** (código).
2. Copie `TG/.env.example` para `TG/.env` e preencha:
   ```
   TELEGRAM_API_ID=seu_numero_aqui
   TELEGRAM_API_HASH=seu_codigo_aqui
   ```
3. Rode o programa (`bash run_tg_copy.sh` ou equivalente no seu terminal).
   Na primeira vez, o Telethon vai pedir o número de telefone e o código que
   o Telegram enviar — isso cria o arquivo `.session` dentro de `TG/`, o
   "login salvo" (só precisa fazer isso uma vez por conta).

## 3. Como descobrir o ID de um chat

O jeito mais simples: encaminhe (forward) qualquer mensagem desse chat para
o bot **@userinfobot** — ele responde com o ID. Canais e grupos aparecem
como um número negativo grande, por exemplo `-1001234567890`.

## 4. As 9 telas

Ao abrir o programa, você escolhe a conta (**Tela 1**, lista de sessões
salvas) e cai direto na tabela de destinos.

### Tela 2 — Chats de destino
Colunas: `#` · `Chat` · `Grupo`. Mostra os destinos já cadastrados —
só os que você participa **e** tem permissão de postar (seção 6
explica os dois termos; não dá pra desligar esse filtro, ele é sempre
assim). Escolher um número **abre direto** a Tela 4 (Chats de Origem)
daquele destino — não existe menu intermediário. `+` leva à Tela 3 pra
cadastrar um destino novo; `-` leva à Tela 8 pra remover um já
cadastrado (inclusive um que tenha saído do filtro acima — seção 6). A
coluna `Grupo` é editada com o comando `E <n> <g>` (seção 6 — sobre
grupos, ver seção 7) — grupo é o que evita repetir conteúdo entre
destinos diferentes.

### Tela 3 — Adicionar chat de destino
Colunas: `#` · `Chat`. Lista os chats que você participa, tem
permissão de postar, e ainda não são destino. Escolher um número
adiciona esse chat como destino e volta pra Tela 2.

### Tela 4 — Chats de origem
Colunas: `#` · `Chat` · `Método` · `Último ID enviado`. Contextual a **um**
destino (o que você abriu na Tela 2) — mostra as origens configuradas
pra alimentar aquele destino específico, entre as que você ainda
participa **e** tem permissão pra compartilhar/encaminhar conteúdo
delas (seção 6 — permissão de postar não entra aqui, é a de origem que
importa). `Último ID enviado`
mostra até onde a cópia já chegou naquela origem, **para o método
atualmente configurado** — se você trocar de método (Tela 6) para um
que produz um resultado visualmente diferente do anterior, esse número
reinicia, porque é uma contagem própria daquele método; se o novo
método produz o mesmo resultado visual que o anterior, o número
continua de onde estava. `+` leva à Tela 5 pra adicionar uma origem
nova; `-` leva à Tela 9 pra remover uma já configurada. `C` (dentro
desta tela) inicia a cópia e abre a Tela 7.

### Tela 5 — Adicionar chat de origem
Colunas: `#` · `Chat`. Mesma lógica da Tela 3, mas pro lado da origem
— participação e permissão de compartilhar/encaminhar (mesma nota da
Tela 4 acima), e ainda não configurados como origem daquele destino.

### Tela 8 — Remover chat de destino
Colunas: `#` · `Chat` · `Grupo`. Alcançada por `-` na Tela 2. Lista
**todos** os destinos já cadastrados, sem nenhum filtro — inclusive um
destino que a conta tenha deixado de participar depois de configurado
(por isso ele já não aparece mais na Tela 2), que continua alcançável
só por aqui. Um número ou lista (seção 5) remove; `V` volta pra Tela 2
sem remover nada.

### Tela 9 — Remover chat de origem
Colunas: `#` · `Chat` · `Método` · `Último ID enviado`. Mesma lógica da
Tela 8, mas contextual a **um** destino (o mesmo da Tela 4 de onde você
veio) — alcançada por `-` na Tela 4.

### Tela 6 — Editar método de envio
Não é uma tabela, é um assistente em etapas, aberto com `E <n>` a partir
da Tela 4:
1. Escolha do método primário: `Encaminhar` (forwardMessages), `Enviar
   mídia` (sendMedia), `Enviar álbum` (sendMultiMedia) ou `Enviar
   mensagem` (sendMessage) — texto puro. Exceção: enquete, contato,
   localização e local chegam como o objeto original em qualquer método
   escolhido aqui, nunca convertidos a texto — mesmo sob `Enviar
   mensagem` (decisão registrada em REVISAO_TECNICA.md, Sessão 66).
2. Uma pergunta por tela, só as que fazem sentido pro método escolhido:
   - **Esconder remetente** (só aparece em `Encaminhar`) — some com o
     aviso "Encaminhada de...", a mensagem chega como se fosse sua.
   - **Manter legenda** — mantém ou remove o texto que acompanha a mídia.
   - **Preview de link** — liga/desliga a pré-visualização de links no
     texto.
   - **Mídia borrada** — entrega a mídia com blur, revelada só quando o
     destinatário toca.

   Exemplo de ponta a ponta: escolher `Enviar álbum` → dizer "sim" pra
   manter legenda → dizer "não" pra mídia borrada → pronto (o único outro
   parâmetro, "Esconder remetente", não se aplica a esse método, então não
   é perguntado). O resultado fica salvo pra aquela origem naquele destino.

### Tela 7 — Status da cópia
Aberta pelo comando `C` na Tela 4: mostra, uma única vez, um resumo por
origem configurada para aquele destino — colunas `#` · `Chat` ·
`Método` · `Pendências` · `Progresso`. `Pendências` mostra quantas
mensagens daquele par estão bloqueadas no momento (chat restrito,
mensagem indisponível, etc.) — o programa continua tentando essas
sozinho, sem você precisar fazer nada; se o motivo se resolver sozinho
no Telegram (ex.: o chat deixa de estar restrito), a pendência some
daqui na próxima tentativa.

Antes de mostrar essa tabela, `C` confere se a conta está em
**quarentena por sanção grave** (abaixo) — se estiver, é recusado na
hora, com o tempo restante, sem sequer montar o resumo.

**Quarentena por sanção de conta:** se o Telegram sinalizar um problema
sério com a conta inteira (excesso de envios tratado como abuso, ou uma
pausa obrigatória de mais de 1 hora), o programa para tudo
imediatamente nessa execução e grava uma quarentena de 24h — diferente
da pausa por destino da seção 6/7, esta é gravada em **disco**, então
sobrevive a fechar e reabrir o programa (inclusive um reinício sozinho
via Termux:Boot). Enquanto durar, `C` é sempre recusado — aqui e também
na retomada automática do Protocolo Fênix — e um aviso já aparece ao
abrir o programa informando quanto tempo falta. Passadas as 24h, `C`
volta a funcionar normalmente; quem decide se o problema de fato
passou é o Telegram, não o programa — a quarentena existe só para o
programa não insistir cedo demais sozinho, não como garantia de que já
resolveu.

`Enter` confirma e começa; qualquer outra tecla cancela e volta pra
Tela 4. A tabela acima é um retrato de antes de começar — ela mesma não
se redesenha sozinha; uma vez iniciada, a cópia mostra o progresso como
linhas de texto simples, na ordem em que cada envio acontece (nunca uma
consulta nova ao Telegram só pra atualizar a tela — a única chamada
real ao Telegram durante a cópia é o próprio envio de cada mensagem).

`S`/`V` param a cópia com segurança a qualquer momento durante o envio:
digite a letra e pressione Enter (é uma linha de comando como outra
qualquer — o programa só a lê depois do Enter, não a cada tecla). Para
envio individual, a mensagem atual termina de enviar normalmente antes
de parar; para "Encaminhar" e álbuns, é o lote ou álbum atual (até 100
mensagens de uma vez — ver seção 8) que termina de enviar E de gravar
localmente antes de parar. Em nenhum caso algo em andamento é cancelado
no meio — por isso `S`/`V` nunca duplica nem perde nada, em nenhum
método de envio.

Fechar o programa direto (`Ctrl+C`, fechar o Termux, desligar o
aparelho) é diferente de `S`/`V` para os métodos "Encaminhar" (lotes de
até 100 mensagens) e álbuns — ver seção 8 para o porquê e o que isso
significa na prática; a garantia de "no máximo uma mensagem em risco"
vale integralmente para envio individual, mas não para esses dois. Em
qualquer caso, na próxima vez que o programa abrir (manualmente, ou
sozinho via Termux:Boot — seção do `termux-boot`), se havia uma cópia
que não tinha chegado ao fim natural ("nada mais para copiar"), ele
**oferece retomar exatamente aquele destino antes de qualquer outra
coisa** — e, se não houver ninguém pra responder (é o caso de um boot
automático, sem terminal interativo), assume que sim e continua
sozinho, sem perder nenhuma mensagem (ver seção 8 sobre a exceção de
duplicação em "Encaminhar"/álbuns).

## 5. Comandos

| Comando | Função |
|---|---|
| `B` | Bloqueia novos comandos até você enviar o API HASH ou o API ID corretos |
| `C` | Inicia a cópia (só na Tela 4 — mostra o resumo da Tela 7 e pede confirmação) |
| `+` | Adicionar chat (leva à Tela 3 ou 5, conforme a tabela aberta) |
| `-` | Remover chat (leva à Tela 8 ou 9, conforme a tabela aberta — ver escopo abaixo) |
| `?` | Mostra este manual, resumido, dentro do programa |
| `V` | Volta uma tela |
| `X` | Vai direto pra Tela 2 (destinos), de qualquer tela |
| `Z` | Desfaz a última exclusão/edição/adição — sua rede de segurança |
| `E <n>` | Edita o método de envio da origem `<n>` → abre a Tela 6 |
| `E <n> <g>` | Muda o grupo do(s) destino(s) `<n>` para `<g>` (`0` = sem grupo) |
| `P<n>` | Vai para a página `<n>` (ex.: `P2`) |
| `O` | Oculta ou mostra os nomes dos chats na tela |
| `S` / `V` | Durante uma cópia (Tela 7): para com segurança, retoma depois de onde parou (`V` também é o "Volta uma tela" de sempre — nesse contexto, os dois têm o mesmo efeito prático) |

**`<n>` aceita número único ou intervalo/lista**, em qualquer comando que
peça índice: `13`, `45-23`, ou combinações como `56-7,3-60,67,100-88` — dá
pra excluir ou reagrupar vários chats de uma vez.

**Removendo:** `-` sozinho **não** apaga nada na hora — ele só leva pra
tela de remoção (Tela 8 a partir da 2, Tela 9 a partir da 4). É lá que
um número ou lista de índices exclui de verdade; `V` a partir de lá
volta sem excluir nada. **Excluir um destino** (na Tela 8) remove esse
destino e **todo** o histórico de qualquer origem que enviava pra ele —
inclusive a lembrança das fotos e vídeos já entregues (antes ela ficava, e
o programa pulava essas mídias se você recadastrasse o mesmo chat).
Exceção: se o destino estava num grupo (seção 7) que ainda tem outros
destinos, o que o grupo já recebeu continua valendo para quem ficou.
**Excluir uma origem** (na Tela 9, que já está presa a um destino
específico) remove só o vínculo *daquela* origem com *aquele* destino —
o que essa mesma origem manda pra outros destinos continua intacto.

Toda ação que apaga ou edita em lote pode ser desfeita na hora com `Z` —
por isso não pedimos confirmação antes de excluir: erre à vontade, `Z`
resolve.

## 6. Participação e permissão (Telas 2 a 5) · Telas 8/9 (remoção)

Nas Telas 2 a 5, todo chat mostrado precisa:

- **Participar** — você tem que fazer parte daquele chat.
- **Ter permissão** — o tipo certo pra cada papel, nunca o do outro:
  nas Telas 2 e 3 (destino), poder **postar** ali (`can_send`); nas
  Telas 4 e 5 (origem), poder **compartilhar/encaminhar** o conteúdo
  de lá (`forwards_restricted`=não). Um chat pode ter só uma das duas
  — ex.: permite receber mensagem sua mas bloqueia encaminhamento do
  que já está lá (serve como destino, não como origem), ou o
  contrário (serve como origem, não como destino) — por isso as duas
  permissões são checadas separadamente, nunca uma pela outra.

Isso é sempre assim nessas quatro telas — não é um filtro pra ligar/
desligar, e não existe comando pra mudar isso. A informação vem do que
o programa já sabe sobre cada chat (varredura inicial + qualquer chat
novo percebido depois) — nunca de uma consulta ao vivo só pra decidir
o que mostrar.

Isso tem uma consequência prática (Sessão 43): se você deixar de
participar de um chat que já era destino ou origem configurada — saiu,
foi removido, ou o chat deixou de existir —, ele some da Tela 2 ou 4 na
próxima vez que o programa varrer seus chats (login seguinte), mas
continua cadastrado, e continua alcançável pra remoção pelas Telas 8/9,
que mostram **todos** os chats já cadastrados, sem esse filtro (é
exatamente pra isso que elas existem — ver seção 4 e seção 5,
"Removendo"). A varredura não sabe diferenciar "saí", "fui removido" e
"o chat acabou" — o Telegram não informa o motivo, só a ausência —, e
nenhuma tela do programa precisa diferenciar: as três somem da tela
principal e ficam esperando por você nas Telas 8/9 do mesmo jeito. Se
a varredura falhar (sem internet, por exemplo) durante um login,
nenhum chat é marcado como deixado por engano — ela só atualiza a
partir de uma varredura que realmente terminou.

## 7. Grupos de chats (evitar repetir entre destinos)

Se você envia para **dois destinos diferentes** e não quer que uma
mensagem já entregue a um deles seja repetida no outro, ponha os dois no
mesmo grupo (`E <n> <g>` na Tela 2, mesmo número de grupo pros dois).

- **Destinos no mesmo grupo:** nunca recebem o mesmo conteúdo duas vezes
  entre si.
- **Destino sem grupo** (`<g>=0`): é tratado como um grupo próprio, de 1
  membro só — a deduplicação dele considera só ele mesmo, não interfere
  com outros destinos.

Dois envios só contam como "o mesmo conteúdo" se, além de vir da mesma
mídia original, o **resultado visível é idêntico** — mesmo cabeçalho (ou
ausência dele), mesmo agrupamento, mesma legenda, mesmo preview de link,
mesma condição de borrado. Métodos diferentes que produzem visual
diferente **não** contam como repetição — o programa entende isso
automaticamente pela configuração de método de cada origem, sem precisar
de nenhum ajuste manual.

## 8. Onde ficam os dados e o que acontece se o programa cair no meio

Tudo fica num único banco SQLite dentro de `storage/`. Cada mensagem
enviada é gravada no banco assim que o Telegram confirma o envio — mas
**a granularidade dessa confirmação depende do método**, e é isso que
determina o que pode acontecer numa queda:

- **Envio individual** (métodos que mandam uma mensagem por vez): cada
  mensagem é uma chamada ao Telegram seguida imediatamente de uma
  gravação local, sem nenhum `await` entre as duas. Por isso, nem `S`/`V`
  nem um `Ctrl+C` de verdade conseguem interromper essa sequência no
  meio (verificado por execução real): ao contrário do lote/álbum
  abaixo, aqui não existe o ponto de código de que o `Ctrl+C` precisaria
  para agir, então a gravação sempre termina antes de qualquer um dos
  dois ter efeito. O que sobra é a mesma categoria de risco das outras
  três formas abruptas de fechar (fechar o Termux, desligar o aparelho,
  queda de energia/`SIGKILL` do sistema — ex.: Android liberando
  memória): se uma delas acontecer bem no instante exato entre o
  Telegram confirmar o envio e essa gravação terminar, só a mensagem
  daquele instante pode ser reenviada — e portanto duplicada — na
  próxima vez; nunca mais que uma, e nunca as que já tinham sido
  gravadas antes. É o mesmo risco do lote/álbum, só que limitado a, no
  máximo, uma mensagem em vez de até cem.
- **"Encaminhar" (lotes de até 100 mensagens) e álbuns**: o Telegram
  confirma o LOTE inteiro numa única chamada, e só depois disso o
  programa grava, uma a uma, a confirmação de cada mensagem do lote no
  banco. Se o programa for interrompido de forma abrupta — `Ctrl+C`,
  fechar o Termux, desligar o aparelho, queda de energia — bem nesse
  intervalo (o Telegram já recebeu o lote inteiro, mas o banco ainda não
  registrou todas as confirmações), as mensagens do lote que ainda não
  tinham sido gravadas são reenviadas na próxima vez que o programa
  rodar, porque nada nelas indica que já chegaram ao destino. O
  resultado é **duplicação, nunca perda** — e, ao contrário do envio
  individual, pode envolver mais de uma mensagem do mesmo lote, não só
  uma. Parar com `S`/`V` não corre esse risco, porque nunca interrompe
  um lote no meio (ver acima): o risco existe só nas quatro formas
  abruptas de fechar o programa, tratadas aqui todas da mesma forma
  (nenhuma delas é "mais segura" que as outras nesse aspecto — inclusive
  `Ctrl+C`, que pode parecer um jeito controlado de fechar, mas cancela
  o envio em andamento exatamente como uma queda de energia cancelaria).
  Entre garantir zero perda (como hoje) e eliminar esse risco raro de
  duplicação, a prioridade é zero perda — mudar isso teria como único
  jeito real estender a mesma exposição para `S`/`V` também, sem reduzir
  a que já existe nas quatro formas abruptas.

Em qualquer um dos dois casos:

- Se a queda não foi um encerramento limpo, a próxima vez que aquele
  destino for retomado (pergunta antes de continuar, ou sozinho, sem
  terminal — seção do `termux-boot`) o programa reprocessa normalmente
  todas as origens configuradas pra ele — a mesma checagem de
  pendências e de mensagens novas que roda em qualquer cópia — o que já
  é suficiente pra identificar e reenviar tudo que ainda faltava. Não é
  preciso nenhuma lógica dedicada a isso, nem se gasta nenhuma
  requisição além da que uma cópia normal já gastaria.
- A única forma de uma mensagem ficar de fato sem ser enviada é o próprio
  Telegram recusar de forma identificável (ex.: chat com encaminhamento
  bloqueado, sem permissão de postar, mensagem de origem indisponível) —
  e mesmo assim, o programa **não desiste**: continua reconsiderando essas
  pendências sozinho (Tela 7, coluna "Pendências"), porque esses bloqueios
  podem ser revertidos por quem administra o chat.

Fora isso — erro de rede, instabilidade momentânea do Telegram — o
programa nunca desiste de uma mensagem. Continua tentando até conseguir
ou até identificar que o motivo é realmente definitivo.

---

## 9. Conferir se o pacote está íntegro (opcional)

Dentro da pasta `TG_COPY`, rode:

```
python3 verify_build.py
```

Leva de alguns segundos a meio minuto. **Não usa a internet, não conecta ao
Telegram e não mexe em `storage/`, `.env` nem nas sessões** — tudo roda numa
pasta temporária. Cada linha começa com `[ OK ]`, `[FALHA]` ou `[PULA ]`.
Se algo der `[FALHA]`, a linha de baixo explica o que está inconsistente (por
exemplo, um erro do Telegram catalogado num arquivo e esquecido em outro). O
`[PULA ]` só aparece quando o Telethon não está instalado onde você rodou;
no Termux ele está, então nada deve ser pulado. Com `-v` mostra mais detalhes.
O programa não usa este arquivo — ele pode ser apagado sem efeito.

## Versão web (sem servidor, sem instalar nada)

### Publicar

1. Uma vez: no repositório, crie `.github/workflows/pages.yml` com o conteúdo do arquivo de mesmo nome do projeto. Em Settings → Pages, escolha "GitHub Actions".
2. A cada versão: envie **um único arquivo**, o `tgcopy.zip` (Add file → Upload files → Commit changes). Não precisa extrair. Enquanto ele existir no repositório, vale o conteúdo dele, não o de arquivos soltos.
3. Em Actions, espere ficar verde. Abra o site e recarregue.

Nunca envie o zip do projeto inteiro, `.env`, `.session` ou `storage/`. Tenha em mãos o API ID e o API Hash.

### Copiar

Escolha a origem, como enviar e o destino, toque em **Revisar e copiar**, confira e toque em **Enviar**. A aba precisa ficar aberta e a tela ligada. **Parar** é seguro.

Fotos e arquivos que o destino já recebeu (do mesmo jeito) não são repetidos, venham de qualquer origem. Mensagens que o Telegram recusar ficam como "pendentes" e são tentadas de novo na próxima cópia. Se o Telegram limitar a conta, as cópias ficam pausadas por 24h.

**Opções de envio** (como no menu de encaminhar do Telegram): remetente, legenda, prévia de link, spoiler e fotos/arquivos ou só o texto. Mostrar o remetente só vale para encaminhamento puro; ao ocultar legenda, prévia ou mídia, ou usar spoiler, o remetente é ocultado.

**Velocidade automática (desde a TG Copy 18)**: não há o que configurar. O app começa em 30 mensagens por minuto, sobe 3 a cada 150 mensagens sem pausa (máximo 55) e limita as remessas por hora (começa em 1.200, máximo 1.400; um lote ou álbum conta como uma). Perto do limite da hora ele desacelera em vez de parar. Quando o Telegram pede pausa, o app espera (depois de pausas de 5 minutos ou mais, com uma folga extra de até 5 minutos), recua para cerca de 60% da velocidade, guarda um teto abaixo do ponto em que a pausa veio e só volta a subir esse teto depois de 7 dias. Na primeira abertura ele aprende com o registro de envio já guardado no aparelho. O aprendizado vai junto na cópia do histórico. 3 pausas em 15 minutos suspendem o destino por 4h. O Telegram não publica os limites, então nenhum ritmo é garantido.

**Para ir mais rápido:** deixe o app aberto na tela. Fora dela o celular costuma pausar a cópia. O botão **Escurecer a tela** deixa tudo preto para poupar bateria sem bloquear o aparelho.

### Grupos

Crie um grupo e adicione destinos a ele. Entre destinos do mesmo grupo, uma foto ou arquivo já entregue a um não é enviado a outro, desde que pelo mesmo método de envio. Textos puros podem se repetir. Tirar um chat do grupo ou excluir o grupo não apaga o histórico. Cada destino fica em um grupo só.

### Histórico

O histórico é o que o app lembra de já ter enviado. Dá para apagar: um chat de todo o histórico; um caminho (origem → destino); ou só um método de um caminho. São duas confirmações, com a quantidade que será esquecida, e é preciso digitar APAGAR. Não há desfazer (o antigo `Z` não existe aqui). As mensagens no Telegram não são apagadas.

### Atenção

- O histórico fica **neste aparelho e neste navegador**. Para usar outro, baixe a cópia na aba "Histórico" (leva também os grupos) e importe lá. Guarde uma cópia de vez em quando: limpar os dados do navegador apaga o histórico.
- O que foi copiado pelo programa do Termux **não é conhecido** pela versão web. Para não repetir, use "Opção avançada → Pular mensagens até o nº" com o "Último ID enviado" que o programa mostra.
- Ainda não existe aqui: várias origens ou destinos de uma vez.

**Registro de envio (aba Histórico):** "Baixar registro de envio" gera um arquivo só com números (horários, quantidades, tempos, velocidade, cota por hora e códigos de pausa do Telegram), sem nomes, números de chat, telefone ou textos. Serve para ajustar o ritmo no futuro. Guarda os últimos 5.000 eventos; "Apagar registro de envio" o limpa sem afetar o histórico.
