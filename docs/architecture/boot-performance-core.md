# Star Frontier — Boot & Performance Core

## Objetivo

Criar um núcleo independente para inicialização Android, diagnóstico do dispositivo e adaptação de desempenho. A primeira tela do aplicativo será uma experiência de boot em tela cheia: prepara o aparelho para executar o jogo, apresenta o estado real da preparação e exibe uma sequência de slides com imagens oficiais do Star Frontier.

O objetivo é ampliar a compatibilidade com diferentes celulares, ajustando a experiência aos recursos realmente disponíveis. Isso não significa garantir execução em qualquer hardware: aparelhos abaixo dos requisitos mínimos devem receber um perfil reduzido ou uma mensagem clara de incompatibilidade, em vez de travar ou aparentar estar prontos.

## Estado atual identificado

- O projeto usa Capacitor 7, Three.js 0.180 e Vite 6.
- O Runtime principal já possui `RuntimeKernel`, `RuntimeBridge`, `RuntimeVisibility` e registro modular de sistemas.
- O fluxo atual em `src/main.js` tem `bootApplication()` e `loadingStep()`, mas o progresso inicial é simulado por percentuais e pequenos atrasos.
- A inicialização completa do Runtime e dos sistemas de gameplay ainda acontece no fluxo `startGame()`.
- Já existem gerenciamento de memória no Runtime e perfis de qualidade gráfica. O novo núcleo deve coordená-los, não criar cópias concorrentes.
- A branch antiga `feature/startup-loading-login-flow` contém um fluxo de entrada anterior e não deve ser usada como base do novo núcleo.

## Arquitetura

### Boot Manager

Responsável por:
- controlar o ciclo de inicialização e as etapas com progresso ponderado;
- publicar estado, etapa atual, progresso e erros para a tela;
- distinguir etapas obrigatórias de opcionais;
- impedir que uma etapa seja marcada como concluída antes de seu trabalho real terminar;
- permitir recuperação controlada quando uma etapa opcional falhar;
- gerir a sequência visual de slides sem atrasar nem bloquear a preparação técnica.

A interface não inventa percentuais nem usa temporizadores para simular carregamento. O progresso é derivado de marcos reais reportados pelos módulos.

### Device Manager

Responsável por coletar um retrato do dispositivo:
- núcleos lógicos reportados pelo navegador;
- estimativa de memória quando a WebView disponibilizar essa informação;
- dimensões, densidade e orientação da tela;
- informações de GPU expostas pelo contexto WebGL já criado pelo jogo;
- bateria, quando a API estiver disponível;
- informações nativas adicionais somente por uma ponte Android/Capacitor implementada e validada.

Cada campo deve informar valor, origem e disponibilidade. Não apresentar estimativas como medições exatas. A WebView não oferece acesso universal ao modelo exato da CPU/GPU, memória livre do sistema, taxa de atualização física ou temperatura da bateria.

#### Display & DPI Adapter — ramificação do Device Manager

Responsável por reconhecer e adaptar a interface às características da tela:
- densidade lógica e `devicePixelRatio`, sem confundir esses valores com DPI físico;
- DPI físico somente quando uma API nativa confiável o fornecer;
- resolução disponível, dimensões CSS, proporção da tela e orientação;
- recortes, barras do sistema e safe areas;
- mudanças de viewport e configuração de exibição durante a execução.

A ramificação ajusta HUD, textos, botões, menus, joysticks, espaçamentos e áreas de toque. Deve usar layout responsivo e limites mínimos/máximos para evitar elementos minúsculos ou enormes.

Manter duas escalas independentes:
- **UI Scaling:** tamanho e disposição dos elementos da interface.
- **Render Scaling:** resolução interna de renderização, controlada pelo Performance Manager conforme a capacidade da GPU.

O jogo adapta sua própria interface; não altera a configuração global de DPI, resolução ou “menor largura” do Android. A adaptação automática é o padrão, mas deve respeitar ajustes manuais do jogador.

### Performance Manager

Responsável por recomendar e coordenar o perfil de execução:
- qualidade gráfica e escala de renderização;
- distância de renderização, sombras e efeitos;
- orçamento de memória/cache e liberação de recursos;
- limites de carga em situações térmicas ou de bateria desfavoráveis.

Deve integrar os perfis existentes em `src/ui/graphicsQuality.js` e o gerenciador de memória já registrado no Runtime. Não alterar warp, física, geometria ou sistemas aprovados. Alterações automáticas precisam respeitar as preferências explícitas do jogador.

### Runtime Manager

Coordena a preparação e inicialização do Runtime já existente. Não substitui `RuntimeKernel` nem `RuntimeBridge`; usa seus contratos e aguarda confirmação de inicialização dos sistemas obrigatórios.

## Fluxo de inicialização

1. Exibir imediatamente a tela de boot em tela cheia.
2. Aplicar o modo imersivo Android quando a camada nativa estiver disponível.
3. Coletar capacidades do dispositivo sem bloquear a interface.
4. Detectar densidade, resolução, proporção e safe areas e aplicar o UI Scaling inicial.
5. Selecionar um perfil gráfico inicial compatível, preservando preferências manuais.
6. Preparar módulos WASM e recursos compartilhados.
7. Inicializar o Runtime e registrar os sistemas essenciais.
8. Carregar recursos de gameplay conforme prioridade e disponibilidade de memória.
9. Confirmar prontidão e então liberar a tela de entrada/menu.

O carregamento da missão após o jogador escolher jogar pode continuar usando a mesma interface, mas com uma sessão de boot separada e etapas específicas da missão.

## Tela de carregamento — experiência visual em slides

A tela de boot deve funcionar como uma apresentação cinematográfica do Star Frontier, além de mostrar que o jogo está sendo preparado.

### Apresentação de imagens

- Exibir slides de fotografias e imagens do próprio universo Star Frontier, em tela ampla e com composição visual semelhante à referência visual compartilhada pelo usuário.
- Priorizar imagens reais do projeto: Aurora-7, interior da nave, ponte de comando, Terra, Lua, superfícies exploráveis, espaço e outros cenários já implementados.
- Cada slide pode ter uma legenda curta e discreta, sem cobrir o assunto principal da imagem.
- Fazer transições suaves e discretas; permitir avançar/passar slides quando houver interação disponível.
- Adaptar enquadramento para diferentes proporções, sem distorcer as imagens e mantendo o assunto principal visível.
- Usar imagens otimizadas e tamanhos responsivos. Carregar primeiro uma versão leve; imagens maiores podem ser carregadas em segundo plano.
- A apresentação não pode competir com a inicialização: não carregar um grande conjunto de imagens de uma só vez, não bloquear a thread principal e não atrasar a prontidão do Runtime.
- Se uma imagem falhar, avançar para outra ou usar um fundo visual de reserva. A falta de imagens nunca pode impedir o boot.
- Respeitar acessibilidade: contraste suficiente para textos, movimento moderado e controles que não dependam de precisão extrema.

### Informações de preparação

Sobre ou abaixo da apresentação, mostrar de forma organizada:
- etapa real atual e progresso real;
- perfil de desempenho selecionado;
- estado resumido de CPU, GPU, memória, bateria e temperatura, somente quando disponíveis;
- resolução, densidade/escala da interface e proporção da tela;
- avisos objetivos quando um recurso estiver indisponível ou quando o aparelho precisar usar qualidade reduzida.

A tela deve deixar claro que o jogo está preparando e ajustando seus recursos. Não prometer que todos os recursos estarão disponíveis em todos os aparelhos.

## Integração Android

O projeto usa Capacitor 7 e Three.js na WebView. Dados como temperatura, memória livre do sistema, modelo exato do processador/GPU e taxa física de atualização exigem APIs nativas ou não são expostos em todos os aparelhos. A ponte nativa deve ser pequena, versionada, tolerante à ausência e nunca bloquear o boot.

## Restrições de implementação

- Preservar Three.js Runtime + C++/WASM.
- Não migrar para Unreal Engine.
- Não criar um segundo Runtime de gameplay nem duplicar o gerenciador de memória existente.
- Não alterar sistemas de nave, Terra, gravidade, propulsão ou warp nesta frente.
- Tratar falha de diagnóstico ou de slide como não fatal; tratar falha de Runtime obrigatório como erro de inicialização recuperável.
- Não usar percentuais fictícios ou atrasos artificiais para simular carregamento.
- Não permitir que a apresentação visual atrase o carregamento técnico.
- Validar build web, testes, APK e comportamento no Galaxy A34 antes de considerar a frente pronta.

## Integração com contas e autenticação

O Boot & Performance Core não autentica o jogador nem armazena credenciais. Quando a preparação técnica terminar, entrega o controle à experiência de entrada da AURORA OS. O cadastro, login, recuperação de acesso, perfil e gerenciamento de sessão pertencem à camada Account Manager / Authentication Service da AURORA OS.

A sequência completa de boas-vindas, cadastro, login, recuperação e liberação do Runtime está especificada em [Account & Authentication Flow](./account-authentication-flow.md). A Runtime Bridge recebe somente um contexto mínimo de sessão validada; senhas e credenciais nunca são encaminhadas ao Runtime.

A autenticação atual ainda é demonstrativa/local conforme o README. Não apresentar o fluxo como autenticação real até que o backend, verificação de e-mail, recuperação e armazenamento seguro de sessão estejam implementados e testados.
