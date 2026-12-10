# Group Core

## Objetivo

O Group Core é a camada de registro, validação e operações explícitas sobre referências `THREE.Group` da cena. Ele fornece um ponto único para localizar grupos e identificar falhas de referência ou de hierarquia.

## Limites de responsabilidade

O Group Core **não**:
- cria grupos ou personagens;
- mantém, atualiza, ativa ou encerra corpos físicos;
- escolhe a posição de gameplay de personagens;
- substitui o Character Runtime Manager;
- decide a arquitetura ou a ordem de inicialização do World;
- descarta geometrias, materiais ou objetos.

O sistema que cria um grupo continua sendo seu proprietário. O Character Runtime Manager continua sendo a autoridade exclusiva pelo ciclo de vida físico de Max e Alexia. O World continua proprietário dos grupos de mundo; os sistemas de nave continuam proprietários dos grupos da nave.

O registro é uma referência não proprietária. `unregister()` não destaca nem destrói o objeto. `detach()` e `attach()` só executam quando solicitados explicitamente.

## API inicial

- `register(id, group, { owner })`: registra um THREE.Group; repetir a mesma referência é idempotente.
- `resolve(id)`: consulta sem gerar erro quando o grupo ainda não está disponível.
- `require(id)`: consulta obrigatória; emite diagnóstico se não existir.
- `attach(id, parent, { preserveWorldTransform })`: operação explícita de hierarquia.
- `detach(id)`: remove o grupo do pai atual sem apagar seu registro.
- `unregister(id, { expectedGroup })`: remove somente o registro.
- `list()` e `getDiagnostics()`: inspeção e diagnóstico.

A implementação não é conectada automaticamente ao loop de gameplay nesta etapa. Primeiro será validada isoladamente e revisada como PR empilhada sobre a branch da workflow 67; a integração com World/Runtime/personagens será uma etapa posterior, baseada nos testes do APK e na revisão das responsabilidades.

## Catálogo de diagnóstico

| Código | Significado |
| --- | --- |
| GROUP-001 | Identificador inválido |
| GROUP-002 | Referência não é um THREE.Group |
| GROUP-003 | Identificador já pertence a outro grupo |
| GROUP-004 | Grupo obrigatório não encontrado/disponível |
| GROUP-005 | Pai inválido para anexação |
| GROUP-006 | Anexação criaria ciclo na hierarquia |
| GROUP-007 | Falha ao anexar grupo |
| GROUP-008 | Falha ao destacar grupo |
| GROUP-009 | Referência divergente ao remover registro |

A ausência temporária de um grupo consultado com `resolve()` é uma condição normal e silenciosa. Use `require()` somente quando a operação realmente exigir que o grupo exista naquele momento.
