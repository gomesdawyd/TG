# TG Copy

Copia mensagens de um chat do Telegram para outro, direto no navegador do celular ou do computador. Não precisa de servidor nem de instalar aplicativo. Versão web atual: **TG Copy 20**.

## Sumário
1. [Antes de começar](#antes-de-começar) · 2. [Publicar](#publicar) · 3. [Primeiro acesso](#primeiro-acesso) · 4. [Como copiar](#como-copiar) · 5. [Opções de envio](#opções-de-envio) · 6. [Velocidade e proteção](#velocidade-e-proteção-da-conta) · 7. [Grupos](#grupos) · 8. [Histórico](#histórico) · 9. [Privacidade](#privacidade-e-segurança) · 10. [Avisos e problemas](#avisos-e-problemas) · 11. [Limites](#limites-conhecidos) · 12. [Para quem programa](#para-quem-programa)

## Antes de começar
- Uma conta do Telegram.
- O **API ID** e o **API Hash**: entre em <https://my.telegram.org> com seu telefone e abra *API development tools*. Eles são pessoais; não compartilhe.
- Um navegador atualizado.
- Copie apenas conteúdo que você tem direito de copiar.

## Publicar
**Uma única vez**
1. No repositório do GitHub, crie o arquivo `.github/workflows/pages.yml` com o conteúdo de `web/.github/workflows/pages.yml` deste projeto.
2. Em *Settings → Pages*, escolha **GitHub Actions**.

**A cada nova versão**
1. *Add file → Upload files*, envie o `tgcopy.zip` (sem extrair) e toque em *Commit changes*.
2. Em *Actions*, espere o sinal verde. Se ficar vermelho, envie novamente o `tgcopy.zip` mais recente.
3. Abra o site, recarregue e confira o número da versão no topo.

Nunca envie ao GitHub o zip do projeto inteiro, arquivos `.env` ou `.session`, nem a pasta `storage/`.

## Primeiro acesso
1. Crie a **senha do cofre** (12 caracteres ou mais) e repita. Ela protege seu login neste aparelho e **não pode ser recuperada**.
2. Informe API ID e API Hash.
3. Informe o telefone com código do país e DDD (ex.: `+55...`).
4. Digite o código recebido e, se você usa, a senha de duas etapas.

Nas próximas vezes basta a senha do cofre.

## Como copiar
1. Na aba **Copiar**, escolha a **origem** (dá para buscar pelo nome).
2. Em **Como enviar**, ajuste as opções.
3. Escolha o **destino**.
4. Toque em **Revisar e copiar**, confira origem, destino, quantidade e tempo estimado, e toque em **Enviar**.

Durante a cópia:
- **Deixe o app aberto na tela.** Trocar de app ou bloquear o celular costuma pausar o envio.
- **Escurecer a tela** economiza bateria sem bloquear o aparelho; toque na tela preta para voltar.
- **Parar cópia** é seguro: o que já foi enviado fica registrado.
- Se a cópia for interrompida, ela aparece já selecionada no próximo acesso.

Só o que é novo é enviado em uma próxima cópia do mesmo par e do mesmo jeito. Em **Opção avançada** você pode pular mensagens até um certo número.

## Opções de envio
| Opção | Efeito |
|---|---|
| Mostrar ou ocultar remetente | Mostra ou não de onde a mensagem veio |
| Mostrar ou ocultar legenda | Mantém ou retira o texto das fotos e arquivos |
| Com ou sem prévia de link | Mostra ou não o quadro do link |
| Spoiler | Borra fotos e vídeos até serem tocados |
| Com mídia ou somente texto | Envia ou não fotos e arquivos |

Algumas combinações são impossíveis; o app ajusta as demais sozinho.

- **Encaminhamento:** vai em lotes de até 100 mensagens. É o modo mais rápido.
- **Como mensagem nova** (sem prévia, com spoiler ou só texto): vai uma mensagem ou álbum por vez e demora mais.

## Velocidade e proteção da conta
Não há o que configurar.
- Começa em 30 mensagens por minuto e sobe 3 a cada 150 sem pausa, até 55.
- Limita os envios por hora (começa em 1.200, máximo 1.400). Perto do limite, desacelera.
- Se o Telegram pede pausa, o app espera e reduz o ritmo. Depois de 7 dias sem pausa, o teto volta a subir aos poucos.
- Pausas de 5 minutos ou mais ganham uma folga extra.
- **3 pausas em 15 minutos:** o destino fica suspenso por 4 horas.
- **Limitação da conta** (`PEER_FLOOD`) ou pausa maior que 1 hora: tudo para por 24 horas.

O Telegram não publica seus limites. O app reduz o risco, mas não o elimina.

## Grupos
Coloque vários destinos em um grupo para que a mesma foto ou arquivo, enviado do mesmo jeito, não se repita entre eles. Textos podem se repetir. Cada destino fica em um grupo por vez. Mudar ou excluir um grupo não apaga o histórico.

## Histórico
É a memória do que já foi enviado; ela evita repetições.
- Apagar não remove nada do Telegram, mas permite que o app envie de novo.
- Dá para apagar um método, um caminho (origem → destino) ou um chat inteiro. São duas confirmações, a segunda digitando `APAGAR`. **Não há como desfazer.**
- **Baixar cópia do histórico** e **Importar histórico** levam histórico, grupos e velocidade aprendida para outro aparelho. Faça uma cópia antes de limpar o navegador ou trocar de celular.

## Privacidade e segurança
- Não existe servidor do TG Copy: o navegador fala direto com o Telegram.
- O login e as chaves da API são guardados **cifrados** (AES-GCM) com sua senha.
- Histórico, grupos e velocidade ficam no navegador **sem cifra** (contêm números de chats e de arquivos, não textos).
- O **registro de envio** tem só tempos, quantidades, tipos e códigos: sem nomes, números de chat, telefone, textos ou data.
- **Ocultar nomes dos chats** protege a tela de olhares.
- **Bloquear** volta à tela de senha. **Sair deste aparelho** apaga o login e mantém o histórico.

## Avisos e problemas
| Aviso ou situação | O que fazer |
|---|---|
| Senha incorreta | Confira a senha. Se esqueceu, limpe os dados do site e entre de novo (o histórico também é apagado) |
| Volte em … (destino suspenso) | Espere o tempo indicado |
| O Telegram limitou sua conta | Espere; não insista por outro aparelho |
| O Telegram pediu uma pausa | Não faça nada: a contagem segue sozinha |
| O Telegram não responde há 30 s | Confira a internet e mantenha o app aberto |
| Operação em andamento em outra aba | Feche a outra aba |
| Chat não aparece | Você precisa poder ler a origem e escrever no destino; recarregue o app |
| Mensagens recusadas | Ficam pendentes e são tentadas na próxima cópia |
| Quiz recusado | Responda ao quiz na origem e copie de novo |
| Versão antiga no topo | Confira o Actions e recarregue a página |

## Limites conhecidos
- A cópia precisa do app aberto.
- Chats que proíbem encaminhamento não podem ser origem.
- Legenda ou texto acima do limite do Telegram é recusado (não é dividido).
- Uma falha do servidor no meio de um lote pode, raramente, repetir mensagens.
- A versão web não lê o histórico da versão de terminal (`storage/`): usar as duas no mesmo destino pode repetir envios.

## Para quem programa
- `web/core.js` (cofre, histórico e cópia), `web/ritmo.js` (velocidade), `web/app.js` (tela), `web/index.html`, `web/test.mjs`.
- Testes: `cd web && node --test`.
- Versão de terminal (Python, Termux): veja `LEIA-ME.md`; checagem com `python3 verify_build.py`.
- Histórico técnico em `REVISAO_TECNICA.md`; regras do projeto em `DIRETRIZES.md`.
