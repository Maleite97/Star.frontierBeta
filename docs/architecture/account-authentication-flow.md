# Star Frontier — Account & Authentication Flow

## Objetivo

Definir a camada de identidade, cadastro, autenticação, recuperação de acesso e perfil do jogador para a AURORA OS. Esta camada é independente do Boot & Performance Core e do Runtime de gameplay. O fluxo de entrada libera o jogo somente depois de uma sessão válida ser confirmada.

Este documento especifica contratos e etapas para implementação incremental. Ele não afirma que autenticação remota já existe: o README atual descreve o login/cadastro como demonstração local. A autenticação real depende de um backend e de armazenamento de sessão seguro.

## Princípios e limites de segurança

- Nunca enviar senha, confirmação de senha ou credenciais de provedor ao Runtime, RuntimeKernel, RuntimeBridge ou sistemas de gameplay.
- Nunca armazenar senha em localStorage, sessionStorage, IndexedDB, arquivos de configuração ou logs.
- Transportar credenciais somente por HTTPS para o serviço de autenticação.
- O backend valida credenciais, estado da conta, verificação de e-mail, expiração e revogação da sessão.
- O cliente recebe uma sessão/token de escopo mínimo e mantém os segredos em armazenamento seguro apropriado à plataforma. No Android, preferir armazenamento protegido por APIs nativas/Keystore por meio de integração Capacitor validada.
- Não confiar em dados de perfil, permissões ou identidade enviados pelo cliente para decisões compartilhadas. O servidor é a autoridade.
- Mensagens de erro não devem revelar se um e-mail está cadastrado; aplicar limitação de tentativas e proteção contra abuso no backend.
- Não bloquear clipboard globalmente nem impedir gerenciadores de senha. Campos podem evitar ações de cópia/recorte quando isso não prejudicar acessibilidade, mas senha deve continuar compatível com preenchimento seguro e gerenciadores de senha.

## Responsabilidades por camada

### AURORA OS — Account Manager

Coordena a experiência de conta e o estado de autenticação no cliente:
- estado atual da conta e da sessão;
- navegação entre boas-vindas, cadastro, login e recuperação;
- carregamento e atualização do perfil;
- logout e expiração local da sessão;
- solicitação de autenticação ao Authentication Service;
- emissão de um contexto de sessão limitado para a Runtime Bridge após validação.

Não executa validação definitiva de credenciais e não substitui o backend.

### AURORA OS — Authentication Service

Adaptador de comunicação com o provedor/backend de identidade:
- cadastro com e-mail e senha;
- login com e-mail e senha;
- confirmação/verificação de e-mail;
- solicitação de recuperação de senha por e-mail;
- conclusão de redefinição com token de uso único;
- renovação, validação e encerramento de sessão;
- normalização de erros sem expor detalhes sensíveis.

O serviço deve depender de uma interface de provedor, não de uma implementação acoplada à UI. A escolha do provedor/backend e suas chaves/configurações deve ser definida antes de habilitar autenticação de produção. Segredos administrativos nunca ficam no APK.

### Profile Service

Carrega e atualiza dados de perfil não secretos associados ao identificador estável da conta. Separar:
- identidade da conta: playerId estável;
- perfil: nome de exibição, preferências e dados públicos/autorizados;
- personagem: entidade fixa definida pelo jogo, com ID e nome estáveis.

A tela de login não pergunta nacionalidade, nome de personagem ou seleção de personagem. Após a confirmação de uma sessão autenticada, o gerenciador central provisiona automaticamente um único avatar para a conta e registra o vínculo entre userId e characterId. Não existe criação manual de personagem no fluxo de entrada ou na AURORA OS. A associação é idempotente: autenticar novamente a mesma conta atualiza o vínculo existente, sem duplicar o avatar.

Max e Alexia são entidades nativas da tripulação, com IDs, núcleos, memórias e sessões independentes. Eles não são o avatar da conta e não podem ser substituídos pelo personagem criado automaticamente para o usuário. O usuário autenticado pode receber permissão para assumir o controle de qualquer tripulante, mas essa permissão não transfere propriedade nem identidade.

### Runtime Bridge / Runtime

A Runtime Bridge só recebe um contexto mínimo e autorizado depois que a autenticação foi confirmada:
- playerId estável;
- identificador da sessão ou prova de sessão de escopo mínimo, quando necessário;
- perfil público/autorizado estritamente necessário;
- permissões/claims validadas e necessárias à sessão;
- estado de autenticação e validade da sessão.

O Runtime associa o jogador à sessão e carrega o estado de jogo permitido. Nunca recebe senha, confirmação de senha, código de recuperação ou credenciais brutas. Operações que afetam multiplayer ou estado compartilhado devem ser validadas pelo servidor.

## Fluxo de telas

### 1. Boot / carregamento

O Boot & Performance Core prepara o dispositivo, os recursos e os módulos necessários. O boot não autentica o jogador e não deve exigir credenciais. Ao concluir, entrega o controle à experiência de entrada da AURORA OS.

### 2. Boas-vindas

Tela de apresentação do Star Frontier com:
- ação principal para criar uma conta;
- ação clara para abrir a tela real de login;
- opção de continuar sem cadastro somente se o produto permitir modo visitante/offline; esse caminho não deve fingir que criou ou autenticou uma conta;
- área informativa do universo: Aurora-7, ponte, Terra, Lua, exploração, novidades e imagens do jogo.

O conteúdo informativo deve carregar de forma progressiva e não bloquear a navegação.

### 3. Cadastro

Formulário simples:
- e-mail;
- senha;
- confirmação de senha;
- ação para criar conta;
- link para voltar ao login.

Validar formato e campos localmente para orientar o usuário, mas deixar a validação definitiva para o backend. Após cadastro, seguir o estado exigido pelo provedor: por exemplo, informar que um link de verificação foi enviado e aguardar a confirmação antes de liberar uma sessão completa, quando essa política estiver habilitada.

### 4. Login real

Interface reformulada, contendo somente:
- e-mail;
- senha;
- ação de entrar;
- recuperação de senha;
- acesso ao fluxo de recuperação/verificação de e-mail, conforme suporte do backend;
- retorno à tela de boas-vindas/cadastro.

Remover nacionalidade, nome do personagem e seleção de personagem desta etapa. Não incluir autenticação demonstrativa local como se fosse login real.

### 5. Recuperação de acesso

- Usuário informa o e-mail.
- Backend envia instrução/link de uso único, sem revelar se a conta existe.
- Link abre fluxo seguro para redefinir senha ou concluir verificação de e-mail.
- Token de recuperação tem validade curta, uso único e é validado exclusivamente pelo backend.
- Exibir confirmação neutra e instruções claras; nunca solicitar senha antiga no fluxo de redefinição.

### 6. Sessão validada e entrada no jogo

1. Authentication Service confirma com o backend a validade da sessão.
2. Account Manager carrega o perfil autorizado.
3. Account Manager prepara um contexto mínimo de jogador.
4. Runtime Bridge recebe esse contexto por uma interface explícita e validada.
5. Runtime associa playerId à sessão ativa, prepara o perfil/estado e inicia a experiência.
6. Se a sessão expirar ou for revogada, bloquear operações protegidas, retornar ao fluxo de login e preservar somente dados locais que possam ser mantidos com segurança.

A falha de autenticação não deve iniciar o Runtime em estado parcialmente autenticado. O boot e a tela de entrada continuam funcionais mesmo se o serviço de conta estiver indisponível, apresentando estado offline/erro sem simular sucesso.

## Contratos lógicos sugeridos

Os nomes abaixo descrevem responsabilidades, não arquivos já implementados.

- AccountManager: getState(), register(input), login(input), logout(), requestPasswordRecovery(email), completePasswordRecovery(input), getProfile(), getRuntimeSessionContext().
- AuthenticationService: registerWithEmail(input), signInWithEmail(input), requestPasswordReset(email), verifyEmail(input), refreshSession(), validateSession(), revokeSession().
- ProfileService: loadProfile(playerId), updateProfile(changes).
- RuntimeBridge: aceitar contexto de sessão somente por método explícito após validação; rejeitar campos de credencial e validar o formato mínimo do contexto.

Os contratos devem ser refinados com os arquivos reais da AURORA OS e da Runtime Bridge antes da implementação. Não criar uma segunda camada de sessão dentro do Runtime.

## Estados mínimos da experiência

- booting
- welcome
- registering
- awaiting_email_verification
- login
- recovering_access
- authenticating
- loading_profile
- authenticated
- starting_runtime
- offline
- error

As transições devem ser explícitas. Somente authenticated pode avançar para starting_runtime, e apenas após validação da sessão e carregamento do perfil necessário.

## Preparação para multiplayer

Mesmo antes da implementação multiplayer:
- usar playerId estável e independente do personagem;
- manter sessão e estado de jogador isolados por usuário;
- não compartilhar coordenadas ou propriedade de personagem entre sessões;
- impedir duplicação de atores e validar propriedade/controle;
- reservar ao servidor autoridade sobre movimentação e ações compartilhadas;
- manter modo offline como sessão local claramente identificada, sem confundi-la com uma conta autenticada.

## Sequência de implementação

1. Mapear o fluxo de entrada atual, telas e chamadas de inicialização; registrar o comportamento existente antes de alterar.
2. Definir o provedor/backend de autenticação, política de verificação de e-mail, recuperação, expiração e revogação.
3. Implementar contratos e testes unitários de Account Manager e Authentication Service usando provedor simulado apenas em testes.
4. Implementar a navegação das telas de boas-vindas, cadastro, login e recuperação, sem conectar credenciais a sistemas de gameplay.
5. Integrar armazenamento seguro de sessão no Android e tratamento de ausência/falha da ponte nativa.
6. Integrar a Runtime Bridge com contexto mínimo de sessão, testes garantindo que credenciais nunca sejam encaminhadas.
7. Executar testes web, build, sincronização Capacitor, APK e testes no Galaxy A34.
8. Só então habilitar o backend de produção e remover o fluxo demonstrativo antigo.

## Critérios de aceite

- Nenhuma senha ou credencial chega ao Runtime ou aparece em logs/armazenamento inseguro.
- Cadastro, login, verificação e recuperação dependem de respostas reais do backend em produção.
- A UI oferece caminhos claros entre boas-vindas, cadastro e login.
- Login contém apenas e-mail e senha; não solicita nacionalidade ou personagem.
- Sessão expirada/revogada não libera o Runtime.
- Falha de rede não é tratada como autenticação bem-sucedida.
- Testes comprovam isolamento por playerId e ausência de dados sensíveis na Runtime Bridge.
- Build e APK são validados sem regressões nos sistemas já aprovados.


## Orquestração central de conta e personagens

O módulo `PlayerCharacterOrchestrator` recebe somente um contexto de sessão já verificado pelo Account Manager/Authentication Service. Ele mantém em memória o vínculo da sessão e usa o registro de personagens para provisionar o avatar da conta com ID estável (`account-avatar:<userId>`, ou ID estável emitido pelo serviço de conta).

- A criação do avatar é uma operação interna e automática; não é uma ação disponível na interface do jogador.
- O registro identifica a origem `account`, o proprietário `ownerUserId`, o papel `account-avatar` e o núcleo/memória próprios.
- Max e Alexia permanecem entidades nativas e não são renomeados nem apropriados pela conta.
- O contexto enviado à IA contém somente campos públicos/autorizados do perfil (nome de exibição, idioma e país, quando disponíveis).
- Senhas, tokens, códigos de recuperação e credenciais de provedores não entram no registro de personagens, na memória positrônica ou no Runtime.
- A autoridade do usuário e a autoridade da IA são verificadas separadamente. A IA não pode administrar a conta, alterar permissões, comprar, transferir propriedade ou trocar o personagem controlado.
- A integração com autenticação real ainda depende de Account Manager, Authentication Service e backend; o orquestrador não simula nem valida credenciais por conta própria.
