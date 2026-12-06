# Gerenciador Central de Personagens IA

## Objetivo

Introduzir uma camada central para registrar e administrar o ciclo de vida das inteligências dos personagens do Star Frontier. A primeira dupla será Max e Alexia; novos personagens poderão ser conectados sem duplicar a infraestrutura de gerenciamento.

## Limite de responsabilidade

O gerenciador central administra identidades de IA, registro de provedores, inicialização, estado online/offline, mensagens e encerramento. Ele não é uma IA superior e não toma decisões no lugar dos personagens.

O gerenciador de IA também não substitui o roster de personagens existente (`characterManager`), nem cria atores Three.js, física, animação, câmera, controles ou sessões de gameplay. Essas responsabilidades continuam separadas.

## Isolamento obrigatório

- Max usa a identidade de IA `max-character-core`.
- Alexia mantém sua identidade de IA atual e sua integração única com o Ship Computer.
- Cada provedor mantém sua própria memória, histórico, personalidade e permissões.
- Nenhuma memória ou contexto privado é compartilhado automaticamente.
- A falha de inicialização de um agente não bloqueia os demais.
- Encerrar ou trocar o personagem controlado não encerra a outra IA.

## Primeira entrega

`src/character/characterAIManager.js` fornece um registro independente de provedores com:

- registro e validação de IDs estáveis;
- inicialização individual ou em lote, com falhas isoladas;
- estados `registered`, `initializing`, `online`, `shutting-down`, `offline` e `failed`;
- encaminhamento de mensagens somente para agentes online;
- encerramento e remoção controlados;
- snapshots de estado sem assumir a implementação interna de cada IA.

## Integração e evolução

A integração da Alexia com o Runtime foi adicionada por meio de um adaptador do provedor já existente do Ship Computer, sem criar uma segunda IA. O provedor de Max permanece independente e poderá evoluir para raciocínio, memória e autonomia próprios.

A integração não altera `main.js`, `gameWorld.js`, a implementação interna do Ship Computer nem o fluxo de login. O registro ocorre em `registerGameRuntimeSystems.js`, respeitando a ordem de inicialização do Runtime.

## Integração da IA existente da Alexia

A identidade de IA registrada é `alexia-ai`. O provedor é `createAlexiaAIProviderAdapter`, que recebe a referência `shipComputer.onboardAI` já criada por `createShipComputer()`. O adaptador valida que `context.shipComputerAI` e a referência do Ship Computer são o mesmo objeto; divergências fazem a inicialização da Alexia falhar de forma isolada.

O adaptador encaminha texto, fala, reconhecimento de voz, histórico, leitura do banco de conhecimento, diagnósticos, rondas, comandos autorizados e vínculo com o controlador da tripulante para os métodos existentes. Ele não importa nem chama `createShipComputerAI()`, não cria banco, não migra memória e não cria núcleo positrônico.

### Ordem no Runtime

```mermaid
flowchart TD
  A[Ship Computer - prioridade 30] --> B[Publica context.shipComputerAI]
  B --> C[Gerenciador Central - prioridade 36]
  C --> D[Registra alexia-ai]
  D --> E[Adaptador valida a mesma instância]
  E --> F[Alexia Crew Runtime - prioridade 40]
  F --> G[Conecta corpo ao mesmo Ship Computer AI]
  C -. falha isolada .-> H[Gameplay e Max continuam]
```

O Runtime encerra em ordem inversa: o corpo da tripulante libera seu vínculo; o gerenciador marca o provedor como offline; por último, o sistema do Ship Computer encerra a sessão e para o reconhecimento de voz. O adaptador não desliga o computador da nave nem destrói a inteligência. O Ship Computer continua sendo o proprietário da energia e do encerramento efetivo da IA de bordo.

A troca de personagem controlado não chama o ciclo de vida do gerenciador de IA. A IA da Alexia continua registrada e online enquanto Max é o personagem controlado; o Runtime do corpo continua responsável por mobilidade, física, animação e interação.

### Arquivos da integração

- `src/character/alexiaAIProviderAdapter.js`: adaptador sem criação de IA.
- `src/core/runtime/systems/characterAIManagerSystem.js`: registro e ciclo de vida isolado no Runtime.
- Testes de identidade, encaminhamento, memória/histórico, voz, encerramento e falha isolada.

## Núcleo de inteligência independente do Max

A auditoria confirmou que `characterCore.js` é o núcleo lógico físico do avatar (saúde, postura, movimento, equipamento e eventos), e `character/index.js` agrega modelo, animação, física, arma e áudio. Nenhum deles implementava personalidade, memória conversacional, raciocínio ou autonomia de IA.

A IA do Max foi adicionada em `src/character/maxCharacterAI.js`, registrada com o ID estável `max-character-core` e conectada ao Runtime por `main.js`. Ela recebe o ator e o estado do mundo por callbacks; não importa nem modifica o núcleo físico. Seu banco persistente é separado em `state.maxCharacterAIDatabase`, sem ler o banco `state.shipComputerAIDatabase` da Alexia.

### Capacidades presentes no núcleo

- Identidade e personalidade próprias, persistidas separadamente.
- Memória de longo prazo, conhecimento, observações e histórico de conversas próprios.
- Comunicação por texto e entrada de voz, além de saída de voz quando o navegador oferece Speech Synthesis.
- Recepção de eventos do mundo e emissão de iniciativas quando a autonomia está habilitada.
- Permissões independentes para observar, inspecionar, acompanhar e interagir.
- Execução de ações somente por um `worldAdapter` injetado e após validação da permissão.
- Snapshot do corpo e do mundo por interfaces de leitura, sem assumir a propriedade do ator.

O gerenciador registra Max e Alexia como provedores distintos e inicializa cada um de forma independente. Uma falha em qualquer um deles não interrompe a inicialização do outro nem do Runtime.

### Limites desta etapa

O repositório não possui um mecanismo de raciocínio generativo geral já conectado ao Max. O núcleo oferece um fallback local de intenções e memória, e aceita um `reasoningAdapter.generateResponse` para raciocínio mais avançado. O adapter externo ainda não está conectado nesta entrega; portanto, não se deve confundir a interface preparada com raciocínio aberto completo.

Da mesma forma, eventos do mundo podem gerar iniciativas e ações podem ser executadas por um `worldAdapter`, mas a navegação física autônoma de acompanhamento ainda depende da integração de movimento/seguimento com o Runtime e de uma arbitragem segura dos controles. A API de voz existe no núcleo, mas a interface de chat e a coordenação de microfone compartilhado entre Max e Alexia ainda precisam ser integradas/validadas.

### Fluxo atualizado

```mermaid
flowchart TD
  A[Runtime / Ship Computer] --> B[Gerenciador Central]
  B --> C[Max - max-character-core]
  B --> D[Alexia - alexia-ai]
  C --> E[IA Max: personalidade, memória e autonomia]
  E --> F[Adaptadores de mundo e ator]
  F --> G[Runtime físico do Max]
  D --> H[Instância original shipComputer.onboardAI]
  H --> I[Memória, permissões e Ship Computer]
  I --> J[Runtime físico da Alexia]
```
