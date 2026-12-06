# Star Frontier — Identidade independente do jogador

## Objetivo

Separar definitivamente quatro conceitos que não podem compartilhar identidade nem ciclo de vida:

1. **Player** — pessoa/conta ou sessão local que está jogando.
2. **Character** — indivíduo persistente do universo, como Max, Alexia ou um avatar de conta.
3. **Actor / Runtime** — representação física ativa de um personagem: transform, corpo, câmera, controles, física e animação.
4. **Character AI** — inteligência associada a um personagem, com personalidade, memória, permissões e ciclo de vida próprios.

O Player Manager não substitui o Character Manager. Ele mantém identidade, sessões, propriedade e permissões de controle; o Character Manager continua sendo o registro dos personagens.

## Modelo de identidade

- playerId identifica o jogador e permanece estável entre sessões.
- accountId referencia a conta autenticada, quando existir. Não é uma credencial.
- sessionId identifica somente uma sessão ativa e deve ser renovado na autenticação/reconexão.
- characterId identifica um personagem e nunca é usado como playerId.
- actor é uma instância física do Runtime vinculada a um characterId, não à conta diretamente.
- coreId identifica um núcleo físico ou de IA e não pode ser usado como identidade de jogador.

## Propriedade e controle são diferentes

Cada jogador mantém duas listas independentes:

- ownedCharacterIds: personagens cuja propriedade persistente pertence ao jogador.
- controllableCharacterIds: personagens que o jogador está autorizado a controlar naquela sessão.

Um jogador pode receber controle temporário de um personagem sem se tornar seu proprietário. Isso permite tripulação compartilhada, assentos de nave e cooperação futura. Um personagem só pode ter um proprietário por vez; o registro recusa uma segunda reivindicação de propriedade.

O controle ainda precisa ser validado pela autoridade da sessão/universo quando o multiplayer autoritativo for implementado. O Player Manager local não é uma autoridade de servidor.

## Fluxo atual

1. O aplicativo restaura os registros de jogador, mas marca todas as sessões persistidas como offline.
2. O dispositivo abre uma nova sessão local para o jogador estável player-local; o sessionId muda a cada inicialização.
3. A sessão local recebe permissão de controle sobre o personagem inicial Max (player-primary), sem reivindicar sua propriedade.
4. Uma conta autenticada só pode ser registrada com verified: true, accountId e sessionId.
5. O avatar de conta é criado/reutilizado no Character Manager e vinculado como propriedade ao Player ID player:<accountId>.
6. Encerrar uma sessão marca o jogador offline, mas preserva personagens, propriedade, identidade e progresso.

## Contratos

src/character/playerManager.js oferece:

- criação/retomada de sessão local;
- registro autenticado com ID estável;
- associação de personagens como propriedade ou permissão de controle;
- seleção de personagem independente por jogador;
- revogação de permissões temporárias;
- validação canControl;
- encerramento de sessão com verificação de sessionId;
- persistência e restauração sem reativar sessões antigas.

src/character/characterManagerService.js inicializa um Player Manager compartilhado ao lado do Character Manager e sincroniza a seleção de personagem com a sessão ativa após a aceitação do Runtime. playerCharacterOrchestrator.js vincula contas autenticadas ao Player ID e ao avatar sem fundir as duas identidades.

## Segurança e isolamento

- Senhas, tokens e credenciais nunca entram no Player Manager.
- IDs de conta e sessão não substituem a identidade do personagem.
- Sessões persistidas são sempre reabertas como offline; autenticação ou retomada explícita é necessária.
- Trocar o personagem ativo não cria, destrói ou reinicializa a IA.
- A IA de Max e a IA original da Alexia continuam pertencendo aos seus respectivos personagens.
- A propriedade não concede automaticamente controle operacional; controle é uma permissão separada.
- O Player Manager não decide propriedade de naves, equipes ou autoridade multiplayer; esses domínios continuam separados.

## Limites desta entrega

Esta etapa conclui a separação local de identidade, roster e sessão e prepara contratos para múltiplos jogadores. Não implementa autenticação real, transporte de rede, servidor autoritativo, sincronização multiplayer ou interface de gerenciamento de contas. Esses serviços deverão fornecer identidades verificadas e validar propriedade/controle no servidor antes de qualquer ação compartilhada.

## Diagrama

```mermaid
flowchart TD
  P[Player Manager<br/>playerId · accountId · sessionId] -->|owns / can control| C[Character Manager<br/>characterId · profile · progress]
  C -->|selected character| A[Actor Runtime<br/>body · transform · camera · physics]
  C -->|owns identity| AI[Character AI Manager]
  AI --> M[Max AI · max-character-core]
  AI --> X[Alexia AI · existing Ship Computer instance]
  P -. future server authorization .-> S[Authoritative Universe Session]
  S -. validates commands and ownership .-> C
```
