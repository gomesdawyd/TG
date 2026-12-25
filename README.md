# TG Copy

Copia mensagens de um ou vários chats do Telegram para outro, direto no navegador do celular ou do computador. Não precisa de servidor nem de instalar aplicativo. Versão web atual: **TG Copy 23**.

## Sumário
1. [Antes de começar](#antes-de-começar) · 2. [Publicar](#publicar) · 3. [Primeiro acesso](#primeiro-acesso) · 4. [Como copiar](#como-copiar) · 5. [Opções de envio](#opções-de-envio) · 6. [Velocidade e proteção](#velocidade-e-proteção-da-conta) · 7. [Grupos](#grupos) · 8. [Histórico](#histórico) · 9. [Privacidade](#privacidade-e-segurança) · 10. [Avisos e problemas](#avisos-e-problemas) · 11. [Limites](#limites-conhecidos) · 12. [Para quem programa](#para-quem-programa)

## Antes de começar
- Uma conta do Telegram.
- O **API ID** e o **API Hash**: entre em <https://my.telegram.org> com seu telefone e abra *API development tools*. Eles são pessoais; não compartilhe.
- Um navegador atualizado: Chrome ou Edge 111+, Firefox 113+, Safari 16.2+ (iPhone com iOS 16.2+). Escurecer a tela sem o aparelho bloquear depende de suporte do navegador.
- No iPhone e no iPad, o Safari pode apagar os dados de um site sem uso por cerca de 7 dias. Faça cópia do histórico (aba **Histórico**).
- Copie apenas conteúdo que você tem direito de copiar.

## Publicar
O site é publicado sozinho quando uma mudança entra na branch `main`.

1. Uma vez só: em *Settings → Pages*, escolha **GitHub Actions**.
2. A cada mudança: junte o pull request (**Merge**) e, em *Actions*, espere o sinal verde. Se ficar vermelho, o site anterior continua no ar.
3. Abra o site, recarregue e confira o número da versão no topo.

Nunca envie ao GitHub arquivos `.env` ou `.session`, nem a pasta `storage/`.

## Primeiro acesso
1. Crie a **senha do cofre** (12 caracteres ou mais) e repita. Ela protege seu login neste aparelho e **não pode ser recuperada**.
2. Informe API ID e API Hash.
3. Informe o telefone com código do país e DDD (ex.: `+55...`).
4. Digite o código recebido e, se você usa, a senha de duas etapas.

Nas próximas vezes basta a senha do cofre.

## Acessibilidade
- Funciona no celular e no computador, por toque, mouse ou teclado (setas trocam de aba).
- Tema claro ou escuro, conforme o aparelho, e zoom do navegador liberado.
- Rótulos para leitor de tela; a contagem regressiva não é anunciada a cada segundo.
- Respeita a opção do aparelho de reduzir movimento.
- Por enquanto, só em português. Se algo dificultar o seu uso, abra uma *issue* (sem dados pessoais).

## Como copiar
1. Na aba **Copiar**, escolha uma ou várias **origens** (busque pelo nome ou toque numa **pasta** do seu Telegram) e toque em **Concluir**.
2. Em **Como enviar**, ajuste as opções.
3. Escolha o **destino**.
4. Toque em **Revisar e copiar**, confira origem, destino, quantidade e tempo estimado, e toque em **Enviar**.

Durante a cópia:
- **Deixe o app aberto na tela.** Trocar de app ou bloquear o celular costuma pausar o envio.
- **Escurecer a tela** economiza bateria sem bloquear o aparelho; toque na tela preta para voltar.
- **Parar cópia** é seguro: o que já foi enviado fica registrado.
- Se a cópia for interrompida, ela aparece já selecionada no próximo acesso.

Só o que é novo é enviado em uma próxima cópia do mesmo par e do mesmo jeito.

### Várias origens para um destino
As origens são copiadas uma depois da outra, com uma só confirmação. Cada caminho lembra o jeito usado da última vez; se você mudar as opções, a mudança vale para todas. A mesma foto ou arquivo vindo de duas origens vai uma vez só. Se uma origem falhar (sem acesso ou encaminhamento proibido), as outras continuam.

Depois da primeira vez, a aba **Histórico** mostra **Copiar novidades para …**: um toque seleciona todas as origens daquele destino.

### Começar de uma mensagem
No Telegram, toque na mensagem e copie o link; cole na busca de origem. Vale para canais e supergrupos da sua lista.

### Opções avançadas
| Opção | Efeito |
|---|---|
| Só fotos, vídeos, áudios ou outros arquivos | Copia apenas os tipos marcados. Uma cópia completa depois não repete essas mídias |
| Somente a partir de uma data | As anteriores não são enviadas nas próximas cópias do mesmo caminho |
| Pular até o nº | Só com uma origem |
| Enviar sem som | O destino recebe sem alerta sonoro |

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
- **Guardar nas Mensagens salvas** e **Restaurar** levam o histórico de um aparelho a outro pelo próprio Telegram. A opção automática substitui a cópia anterior criada no mesmo aparelho. O arquivo contém números de chats e de arquivos e os nomes dos seus grupos do app, nunca textos de mensagens.
- **Baixar cópia do histórico** e **Importar histórico** levam histórico, grupos e velocidade aprendida para outro aparelho. Faça uma cópia antes de limpar o navegador ou trocar de celular.

## Privacidade e segurança
Não existe servidor do TG Copy, nem anúncios ou estatísticas de uso: o navegador fala direto com o Telegram. O site é hospedado no GitHub Pages, e o GitHub recebe dados técnicos do acesso, como o endereço IP.

### O que fica no seu aparelho
| Dado | Cifrado? | Como apagar |
|---|---|---|
| Login e chaves da API | Sim (AES-GCM, com sua senha) | **Sair deste aparelho** |
| Histórico (números de chats, mensagens e arquivos, datas de envio) | Não | Aba **Histórico** |
| Grupos (os nomes que você deu) | Não | Aba **Grupos** |
| Velocidade aprendida e horários da última hora | Não | Fica para proteger a conta |
| Preferências e cópia interrompida | Não | **Apagar todos os dados** |
| Registro de envio (só se você ligar) | Não | **Apagar registro de envio** |

Textos, fotos, nomes de chats e telefone não são gravados.

### Registro de envio
- **Vem desligado.** Para ligar: aba **Histórico** → **Gravar o registro de envio**.
- Guarda horários, durações, quantidades, tipos de conteúdo, se o aparelho é móvel e códigos do Telegram.
- Não guarda nomes, números de chat, telefone, textos nem chaves.
- Guarda no máximo 5.000 eventos. Os com mais de 30 dias são descartados ao abrir o app ou ao gravar um novo.
- Não é enviado a ninguém. Só sai do aparelho se você tocar em **Baixar** e compartilhar o arquivo.
- O arquivo baixado tem um resumo e troca data e horário por segundos desde o primeiro evento.

### O que vai para o seu Telegram
Se você usar **Guardar nas Mensagens salvas** (ou a opção automática), um arquivo com histórico, grupos e velocidade vai para a sua conta. Ele não tem a cifra da sua senha.

### Cuidados
- **Ocultar nomes** troca nomes por códigos (os 4 últimos dígitos do número do chat). Para mostrar de novo é preciso a senha; 3 erros bloqueiam por 5 minutos. Protege a tela, não o Telegram.
- **Bloquear** volta à tela de senha. **Sair deste aparelho** apaga o login e mantém o histórico.
- **Apagar todos os dados deste aparelho** (aba **Histórico**) é o indicado para aparelho emprestado ou compartilhado. Ficam só a velocidade aprendida e os bloqueios de proteção em andamento.
- Outros sites publicados no mesmo endereço `usuario.github.io` compartilham o armazenamento do navegador e podem ler o que não é cifrado. Quem publicar o TG Copy deve usar esse endereço só com páginas de confiança.

## Avisos e problemas
| Aviso ou situação | O que fazer |
|---|---|
| Senha incorreta | Confira a senha. Se esqueceu, toque em **Esqueci a senha** (apaga também o histórico) |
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
- Chats que proíbem encaminhamento não podem ser origem. Mensagens protegidas ou autodestrutivas são sempre puladas.
- Tópicos de fóruns não são escolhidos separadamente: a origem traz todos e o envio a um fórum cai no tópico geral.
- Legenda ou texto acima do limite do Telegram é recusado (não é dividido).
- Uma falha do servidor no meio de um lote pode, raramente, repetir mensagens.
- A versão web não lê o histórico da versão de terminal (`storage/`): usar as duas no mesmo destino pode repetir envios.

## Para quem programa
- `core.js` (cofre, histórico e cópia), `ritmo.js` (velocidade), `app.js` (tela), `index.html`, `test.mjs`.
- Testes: `node --test`.
