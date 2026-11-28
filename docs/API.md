# Contrato da API

## Pausa temporária do CFC/Autoescola (12/11/2026)

Com `CFC_MODULE_ENABLED=false` (padrão), todos os endpoints
`/api/v1/cfc/` recusam operações com HTTP 403, incluindo leitura privada,
pré-cadastro, reenvio e ativação por convite. A pausa não apaga registros nem
altera a elegibilidade dos instrutores. A reativação exige configuração
explícita e revisão do fluxo operacional.

## Interesse em disponibilidade de instrutor (ampliação local, 13/11/2026)

`GET /api/v1/marketplace/availability-interest/` retorna `{enabled:false}`
até o superusuário ativar a política com prazo, aviso vigente e texto de
consentimento específico. Quando ativa, informa versão do aviso, versão/texto
do consentimento e prazo em dias. `POST` recebe `scope` (`UF`, `CITY` ou
`REGION`), UF, cidade obrigatória nos dois últimos casos, região obrigatória
em `REGION`, nome, telefone com
DDD, data de nascimento (usada só para aferir maioridade), versões, aceite
explícito e UUID de idempotência. Retorna protocolo e data de expiração;
repetições do mesmo UUID não geram outro registro. Não retorna telefone/nome.

`POST /api/v1/marketplace/availability-interest/withdraw/` recebe protocolo e
telefone e responde genericamente, excluindo o registro quando ambos
correspondem. Ambos os POSTs têm limite de envio; a nova finalidade permanece
desativada até a aprovação do aviso de privacidade versionado e ativação
explícita da política. A busca por GPS não envia coordenadas ao cadastro de
interesse; o visitante confirma UF, cidade e região no formulário. A migração
prepara uma política desativada com prazo de 90 dias e texto de consentimento.

## Hotfix documental de 27/09/2026

### Complementação após verificação concluída

`GET /api/v1/instructor/verification/` também informa `can_start_supplement` e
`is_supplement`. Para perfil real verificado, ainda não publicado e com upload técnico
disponível, `POST /api/v1/instructor/verification/supplement/` abre um novo rascunho
vinculado à solicitação `VERIFIED` anterior; a repetição é idempotente. Um complemento
rejeitado pode ser refeito em outro rascunho. CPF não pode ser alterado no complemento.
O upload usa a mesma rota privada já existente; o envio exige ao menos um anexo CLEAN.
Ao enviar, a verificação corrente fica pendente e a publicação permanece bloqueada.
Cada documento complementar requer decisão individual do revisor responsável antes
da nova verificação humana. A decisão anterior permanece no histórico; nenhum anexo
gera verificação, publicação ou autorização oficial automaticamente.

Quando uma edição sensível do titular invalida um perfil antes publicado, a resposta
também distingue `profile_verification_status`, `publication_status` e
`reverification_required` do status da solicitação antiga. Nesse caso,
`can_start_supplement` permite abrir uma nova solicitação vinculada à última
verificação humana, desde que o upload privado esteja disponível. A nova revisão
e a republicação continuam decisões humanas separadas.

`GET /api/v1/instructor/verification/` informa `document_upload_available`,
`document_types` e `requirements` separadamente. Zero requisitos aprovados não impede
upload voluntário quando o gate técnico está ativo.
Para um rascunho inicial com upload real habilitado, também informa
`submission_blockers: string[]`: pendências legíveis de dados e documentos que o
próprio instrutor pode corrigir. Não inclui prontidão regulatória da UF nem
substitui a análise humana. `POST /api/v1/instructor/verification/submit/`
responde 400 com `detail` e mantém o rascunho quando faltam esses itens;
o mesmo vale para indisponibilidade técnica do upload real configurado.
Complementações de solicitação já verificada seguem seu contrato próprio.

`POST /api/v1/instructor/verification/documents/` recebe multipart `file` e
`document_type` (`DRIVER_LICENSE`, `PROFESSIONAL_CREDENTIAL`, `PROFESSIONAL_CERTIFICATE`, `OTHER_PROFESSIONAL`),
ou `requirement_id` de regra territorial aplicável. Não informar ambos.
UUID/tipo inválidos recebem 400. Documento retorna tipo/label, nome original seguro,
data, `requirement_id` opcional e resultado antimalware. Não retorna URL pública.
Os estados técnicos são mapeados para mensagens amigáveis pela UI.
Somente o titular em DRAFT envia/remove; submissão exige todos os anexos CLEAN.
Download de evidência REAL permanece restrito ao revisor responsável durante UNDER_REVIEW.
PDF/JPEG/PNG limpos podem ser visualizados em aba privada (`Content-Disposition: inline`),
com `Cache-Control: private, no-store`, `nosniff` e auditoria; nenhuma URL pública é criada.
Detalhes operacionais em `PROFESSIONAL_DOCUMENT_UPLOAD_HOTFIX.md`.

`GET /api/v1/instructor/profile-photo/` informa ao próprio instrutor real se o envio está disponível, o estado do anexo mais recente e o link privado auditado. `POST` na mesma rota recebe multipart `file` (JPEG/PNG até 5 MB) e `publication_authorized=true`; exige armazenamento privado e ClamAV operantes. Uma foto pendente impede outro envio até revisão humana. O anexo é independente dos documentos profissionais e nunca aprova o perfil. `GET /api/v1/instructors/profile-photos/{uuid}/` libera somente foto aprovada, autorizada e vinculada a perfil efetivamente elegível/publicado no modo de dados corrente.

`GET /api/v1/account/me/` inclui `instructor.offers` por categoria, com preço, duração e estado ativo. `PATCH /api/v1/account/me/` aceita `categories` e `offers: [{category, price_amount, duration_minutes}]` no mesmo pedido. Cada oferta deve ter categoria declarada, preço e duração próprios; categorias repetidas e mistura com os campos legados de preço único são rejeitadas. O envio é transacional e auditado. Declarar A+B não copia a oferta de A para B nem verifica/publica o perfil: a publicação manual exige oferta ativa para cada categoria declarada e os demais gates existentes.

## CODEX 02E — onboarding sintético

`POST /api/v1/demo/instructor-onboarding/` aceita somente o formulário DEMO das cinco
etapas, exige confirmação de dados sintéticos e consentimento da localização de
atendimento. Não aceita CPF, CNH, residência ou upload. Cria conta sintética sem senha
utilizável e termina em `SUBMITTED/UNPUBLISHED`. Não há endpoint público de revisão,
verificação ou publicação.

## Configuração organizacional administrativa

`PlatformOrganization` é configurada exclusivamente no Django Admin. Não existe rota
pública em `/api/v1` para criar, alterar, validar ou consultar os dados administrativos
do controlador. Avisos/termos futuros só poderão consumir uma projeção pública mínima e
aprovada; esta fatia não criou essa projeção.

## Descoberta geoespacial e contato comercial — Fatias 3 e 4

- `GET /api/v1/geocoding/search/?q=Porto%20Alegre%2C%20RS&limit=5`: autocomplete/geocoding brasileiro pelo adapter MapTiler executado no backend; aceita cidade, bairro e CEP, sujeito à capacidade do provider.
  Cada resultado inclui `city`, `uf` canônica (sigla de duas letras), coordenadas e
  `uf_resolution=RESOLVED|NEEDS_CONFIRMATION`. O parser utiliza códigos estruturados ou
  nomes exatos de estado em `region`/`subregion`, inclusive `Distrito Federal` → `DF`;
  contexto insuficiente ou contraditório mantém `uf` vazia e exige confirmação explícita.
  O onboarding real permite buscar cidade, bairro ou ponto público e ajustar um marcador no mapa;
  não solicita endereço residencial, rejeita resultado pertencente a outra cidade/UF e não
  persiste o texto usado na busca. As coordenadas públicas são reduzidas para duas casas decimais
  no backend antes da persistência.
- `GET /api/v1/instructors/search/?latitude=-30.0346&longitude=-51.2177&radius_km=10&category=B&uf=RS`: busca PostGIS; `category` é opcional. Quando informado, aceita A, B, C, D ou E e exige categoria declarada e oferta ativa correspondente. Quando omitido, busca todas as categorias declaradas com oferta ativa; `offer_category` identifica a categoria da oferta usada para preço/duração e contato. `radius_km` aceita inteiro de 1 a 5000, e sua omissão busca sem limite de distância. A busca manual inicia sem categoria, raio ou filtro implícito de veículo. Quando a localidade resolvida é uma cidade, o cliente envia `uf` canônica e `city` (até 100 caracteres), inclusive em links antigos sem `cidade`, para manter o resultado nessa cidade; bairro/endereço, CEP e GPS não recebem filtro de cidade implícito e podem alcançar todo o Brasil quando não há raio. `focus_id` opcional aceita UUID e prioriza um perfil que já satisfaz todos os filtros, para que o clique no diretório permaneça visível mesmo com limite de resultados. Também aceita `transmission`, `vehicle_available`, `max_price` e `ordering=distance|price`. Mantém o limite configurado de resultados e os gates de publicação/oferta; retorna preço decimal em BRL, duração e projeção pública do veículo.
- `GET /api/v1/instructors/states/`: retorna UFs com profissionais pesquisáveis e `cities` (`name`, `count`, `instructors`) por área pública de atendimento. Cada instrutor da lista contém `id`, `display_name`, coordenadas públicas aproximadas (`latitude`, `longitude`), categorias com oferta ativa, menor valor de aula (`price_amount`, `price_from`), duração, veículo cadastrado e URL da foto de perfil aprovada, quando disponíveis. Esses dados montam os cartões da cidade e abrem o mapa filtrado por cidade/UF com foco no perfil escolhido. A lista exige ponto público autorizado e oferta ativa em categoria declarada; não inclui perfis não publicados, foto não aprovada nem localização residencial.
- `GET /api/v1/instructors/{uuid}/`: projeção pública mínima do perfil publicável, incluindo oferta ativa.
- `POST /api/v1/instructors/{uuid}/whatsapp-contact/`: registra um clique deduplicado por sessão/instrutor/hora e devolve `destination_url` para `wa.me`; não envia mensagem e não devolve o telefone bruto.

A resposta é mínima, informa `demo` conforme o modo, é ordenada por distância ou preço e nunca
contém `private_location`, endereço, telefone bruto, credencial ou elegibilidade. Não expõe nota
enquanto não houver avaliações reais. Raios aceitos:
5, 10, 20 e 50 km; o total é limitado no servidor. Perfis sintéticos são excluídos
quando o modo sintético está desligado. Sem o gate real, nenhum perfil real é retornado.
A consulta não cria `StudentDemand` nem persiste a coordenada pesquisada.
Os eventos comerciais persistidos são `SEARCH_PERFORMED`, `SEARCH_RESULT_IMPRESSION`,
`INSTRUCTOR_PROFILE_VIEWED` e `WHATSAPP_CONTACT_CLICKED`; armazenam somente hash de sessão,
origem, categoria e localidade agregada, sem fingerprint ou coordenada individual.

Fonte oficial dos comportamentos HTTP internos. Endpoints são implementados somente na fase indicada pelo plano e publicados no OpenAPI quando existirem; esta lista não autoriza antecipar escopo nem inventar integração externa.

Base: `/api/v1`.

## Verificação profissional — Fatia 8M

- `GET /instructor/verification/`: retorna somente status, datas, mensagem segura e CPF mascarado
  da solicitação pertencente à conta autenticada.
- `PATCH /instructor/verification/`: valida e protege o CPF do próprio instrutor; nunca devolve o
  valor integral, ciphertext ou fingerprint.
- `POST /instructor/verification/submit/`: envia a solicitação. Repetição após envio retorna o
  mesmo estado sem criar nova solicitação ou novo evento de submissão.

Não há endpoint público de decisão. Revisão e decisão são administrativas, com permissão explícita,
MFA, auditoria e bloqueio concorrente. `VERIFIED` não altera `publication_status`.

## Conta própria e privacidade — Fatia 7

- `GET/PATCH /account/me/`: retorna a projeção da própria conta e aceita somente campos cadastrais
  e comerciais autorizados. Campos desconhecidos ou críticos são rejeitados. E-mail é somente
  leitura até existir revalidação. Alterações profissionais sensíveis invalidam verificação e
  publicação pelo serviço de domínio.
- `GET/POST /privacy/requests/`: lista somente pedidos do titular autenticado e registra uma nova
  solicitação para análise. `DELETION` não elimina a conta de forma síncrona.
- `GET /privacy/notice/`: projeção pública mínima da versão vigente e dos dados confirmados do canal
  de privacidade.

Nenhum desses contratos libera dados reais ou substitui os gates jurídicos e operacionais.

## Convenções

- JSON UTF-8; arquivo usa fluxo de upload explicitamente documentado;
- UUID opaco em recursos públicos; documento, CPF, placa completa e IDs de fornecedor não entram em URL pública;
- timestamps ISO 8601 com timezone e persistência UTC; datas civis sem conversão de timezone;
- dinheiro como objeto `{ "amount": 12345, "currency": "BRL" }`, em unidade mínima;
- paginação por cursor para listas mutáveis; `next_cursor` opaco e limite máximo do servidor;
- filtros com allowlist; ordenação estável; busca pública nunca retorna inelegíveis;
- sessão Django por cookie Secure/HttpOnly/SameSite; mutações exigem CSRF;
- `X-Request-ID` aceito se válido ou gerado; sempre retornado;
- `Idempotency-Key` obrigatório nas operações declaradas; chave é escopada por conta, operação e payload canônico;
- payload diferente com a mesma chave retorna `IDEMPOTENCY_KEY_REUSED`;
- cliente nunca define papel interno, status, elegibilidade, preço calculado, comissão ou lançamento;
- breaking change exige nova versão; campos aditivos respeitam compatibilidade e OpenAPI.

## Respostas

Recurso único usa o próprio objeto JSON. Lista:

```json
{
  "results": [],
  "page": {
    "next_cursor": null,
    "has_more": false
  }
}
```

Erro estável:

```json
{
  "error": {
    "code": "BOOKING_SLOT_UNAVAILABLE",
    "message": "O horário não está mais disponível.",
    "details": {},
    "request_id": "00000000-0000-0000-0000-000000000000"
  }
}
```

`message` é segura e traduzível; cliente decide pelo `code`. `details` não expõe existência de conta, dado protegido, stack, payload de fornecedor ou policy interna.

|        HTTP | Uso                                                             |
| ----------: | --------------------------------------------------------------- |
| 200/201/204 | sucesso conforme operação                                       |
|         400 | formato/validação sintática                                     |
|         401 | sessão ausente/inválida                                         |
|         403 | autenticado sem permissão ou MFA requerido                      |
|         404 | inexistente ou oculto por autorização por objeto                |
|         409 | estado, versão, idempotência ou concorrência conflitante        |
|         410 | desafio, hold ou URL temporária expirados quando seguro revelar |
|         422 | regra de domínio não satisfeita                                 |
|         429 | limite excedido, com retry seguro quando aplicável              |
|         503 | dependência indisponível sem confirmação do efeito              |

## Concorrência, versão e idempotência

- recursos editáveis retornam `version`; update sensível envia `If-Match`/versão esperada;
- proposta aceita referencia `proposal_id` e `proposal_version` exatos;
- aceite, pagamento, recebedor, reembolso e operações financeiras exigem `Idempotency-Key`;
- upload possui correlação própria; substituição não apaga evidência já usada em decisão;
- webhooks usam ID do evento do provedor + hash permitido, além de assinatura;
- timeout de operação externa retorna estado consultável; cliente não deve assumir falha nem repetir sem a mesma chave;
- resposta idempotente repete status/corpo compatíveis da primeira conclusão.

## Representações mínimas

### Elegibilidade

```json
{
  "can_publish": false,
  "can_accept_paid_booking": false,
  "reasons": [
    { "code": "DOCUMENT_REQUIRED", "resource_id": "uuid", "action": "UPLOAD" }
  ],
  "rule_version": "eligibility/2026-07-22",
  "evaluated_at": "2026-07-22T12:00:00Z"
}
```

Razões são estruturadas, seguras e calculadas no backend. Não expõem regra de antifraude, mas permitem compreender a decisão objetiva e pedir revisão humana.

### Proposta e booking

Proposta inclui autor, destinatário, oferta, início/fim, ponto minimizado, veículo quando aplicável, preço total, versão de política e expiração. Booking retorna estado comercial, snapshots, `hold_expires_at` quando `HELD` e referências separadas a resumo de pagamento/disputa; nunca copia o estado financeiro para `status`.

### Extrato

Cada item informa fato, débito/crédito na perspectiva autorizada, valor, moeda, data efetiva, origem segura e saldo derivado quando suportado. Não oferece mutação, depósito, saque ou transferência entre usuários.

## Autenticação e conta — A3–A6

```http
POST   /auth/register
POST   /auth/login
POST   /auth/logout
POST   /auth/email/request-verification
POST   /auth/email/verify
POST   /auth/phone/request-code
POST   /auth/phone/verify
POST   /auth/password/request-reset
POST   /auth/password/reset
POST   /auth/mfa/challenge
GET    /me
GET    /me/sessions
DELETE /me/sessions/{session_id}
```

Registro recebe apenas dados de conta permitidos; papel é escolhido em operação posterior. Solicitações de login/recuperação usam respostas antienumeração. Segredo de desafio é write-only e nunca reaparece.

### Google — Gate A19/M2.1, rotas inexistentes antes do gate

```http
POST   /auth/google/start
GET    /auth/google/callback
POST   /me/external-identities/google/link
DELETE /me/external-identities/google
```

OIDC termina em sessão Django. Callback valida assinatura, issuer, audience, expiração, `state` e `nonce`; `sub` identifica o vínculo. Coincidência de e-mail não vincula conta. Link/unlink exige reautenticação e não remove o último método válido de acesso.

## Jurídico, pessoa e papel — A7–A11

```http
GET    /legal/documents/current?audience=STUDENT
POST   /me/legal-acceptances
GET    /me/legal-acceptances
POST   /me/consents
GET    /me/consents
POST   /me/consents/{consent_id}/withdraw
GET    /me/person
PATCH  /me/person
POST   /me/roles
GET    /me/roles
GET    /student/profile
PATCH  /student/profile
```

Aceite obrigatório registra contrato/termo exato em `LegalAcceptanceRecord`; concessão e retirada opcionais registram `ConsentRecord` por finalidade. Nenhuma rota de aceite concede consentimento, e retirada não desfaz tratamento anterior lícito nem impede finalidade sustentada por outra base informada.

### Termos públicos e aceite versionado

- `GET /api/v1/legal/documents/student/` e `GET /api/v1/legal/documents/instructor/`
  são públicos e retornam somente a versão vigente, data de vigência, conteúdo, SHA-256 e canal
  de contato;
- `POST /api/v1/legal/acceptances/` exige sessão autenticada, audiência, aceite explícito dos
  Termos e ciência explícita da Política de Privacidade vigente;
- o registro referencia as duas versões exatas, é idempotente para a mesma combinação e não
  cria `ConsentRecord`;
- `GET /api/v1/legal/acceptances/` retorna exclusivamente o histórico da própria conta;
- documento publicado e registro de aceite são imutáveis; alteração material cria nova versão.

### Cadastro transacional de instrutor em produção por capability

- `POST /api/v1/marketplace/accounts/register/` recebe audiência, dados mínimos, versões exatas,
  aceite explícito dos Termos e ciência da Política;
- o backend confere as versões vigentes e cria conta, pessoa, papel, perfil, aceite e auditoria na
  mesma transação; qualquer falha desfaz o conjunto completo;
- para instrutor, a operação exige `INSTRUCTOR_REGISTRATION_MODE=PRODUCTION` e as capabilities
  `REAL_ACCOUNT_REGISTRATION`, `REAL_PERSONAL_DATA` e `REAL_INSTRUCTOR_REGISTRATION`; ela não
  depende do marcador global das demais funcionalidades;
- aluno continua sujeito ao gate independente `REAL_STUDENT_USE`; com os gates da audiência
  desligados, a API responde de forma fechada e não cria conta;
- instrutor real nasce não verificado e não publicado. A rota não recebe documento profissional,
  decisão de verificação, decisão de publicação, papel adicional nem estado crítico do cliente.
- `PATCH /api/v1/account/me/` permite ao titular real completar dados não documentais, WhatsApp,
  primeira oferta e veículo quando as capabilities correspondentes estiverem ativas; campos de
  papel, verificação e publicação são rejeitados por mass assignment;
- quando latitude/longitude públicas são informadas, a API exige que o ponto
  aproximado esteja dentro da malha da UF declarada no Brasil. Ponto fora da UF
  retorna erro de validação; cidade/UF podem ser salvas sem coordenada se o
  serviço de geocodificação estiver indisponível. Ao trocar cidade/UF, o ponto
  público anterior é removido e a autorização anterior é revogada; a nova área
  exige autorização explícita;
- a verificação administrativa real não recebe arquivo: registra operador, autoridade, método e
  referência mínima permitida. A publicação permanece uma decisão manual separada e auditada.
- `POST /api/v1/marketplace/password-reset/request/` responde genericamente para impedir enumeração
  e envia token de uso único pelo backend transacional configurado;
- `POST /api/v1/marketplace/password-reset/confirm/` exige token válido e senha com no mínimo dez
  caracteres. Solicitação, confirmação, cadastro e login possuem rate limit próprio.

O contrato futuro de papéis deverá permitir concessões idempotentes de `STUDENT`, `INSTRUCTOR`, `DOCTOR` e `PSYCHOLOGIST` conforme policy explícita de compatibilidade. Combinação incompatível retorna erro estável sem remover papéis existentes. Cada endpoint protegido exige papel, perfil, verificação e autorização próprios; papel coincidente não concede publicação nem capacidade transitiva. Administração de `Clinic` usa recurso organizacional `ClinicMembership`, não papel pessoal `CLINIC`. O path e payload definitivos serão estabilizados antes da implementação; o antigo contrato singular `POST /me/business-role` está substituído.

## Credenciamento do instrutor — A12–A17

```http
GET    /instructor/profile
PATCH  /instructor/profile
POST   /instructor/application
GET    /instructor/application
POST   /instructor/application/submit
GET    /instructor/document-requirements
GET    /instructor/documents
POST   /instructor/documents
POST   /instructor/documents/{document_id}/replacement
DELETE /instructor/documents/{document_id}
GET    /instructor/vehicles
POST   /instructor/vehicles
PATCH  /instructor/vehicles/{vehicle_id}
GET    /instructor/eligibility
POST   /instructor/eligibility-review-requests
```

Documento só pode ser removido se estiver em estado descartável e não for evidência; caso contrário é revogado/substituído conforme domínio. Upload passa por quarentena e scan antes de revisão. Download administrativo ou do titular usa autorização just-in-time e URL assinada curta/redirecionamento seguro, nunca URL persistida no recurso. Despublicação automática objetiva informa motivo/versão e admite pedido auditável de revisão humana.

## Oferta, disponibilidade e marketplace — B1–B4

```http
GET/POST    /instructor/service-areas
PATCH/DELETE /instructor/service-areas/{area_id}
GET/POST    /instructor/offerings
PATCH       /instructor/offerings/{offering_id}
POST        /instructor/offerings/{offering_id}/activate
POST        /instructor/offerings/{offering_id}/pause
GET/POST    /instructor/availability-rules
PATCH/DELETE /instructor/availability-rules/{rule_id}
GET/POST    /instructor/availability-exceptions
DELETE      /instructor/availability-exceptions/{exception_id}
GET         /marketplace/instructors
GET         /marketplace/instructors/{instructor_id}
GET         /marketplace/instructors/{instructor_id}/offerings
GET         /marketplace/offerings/{offering_id}/slots
GET         /marketplace/instructors/{instructor_id}/reviews
```

Filtros permitidos: ponto/raio ou cidade/UF, categoria, transmissão, veículo, data, faixa de preço e nota. Precisão residencial não é retornada. Slot é indicativo até o aceite transacional.

## Solicitações, propostas e reserva — B5–B6

```http
POST /lesson-requests
GET  /lesson-requests
GET  /lesson-requests/{request_id}
POST /lesson-requests/{request_id}/proposals
POST /lesson-proposals/{proposal_id}/accept
POST /lesson-proposals/{proposal_id}/decline
POST /lesson-requests/{request_id}/cancel
GET  /bookings
GET  /bookings/{booking_id}
POST /bookings/{booking_id}/cancel
```

`POST /lesson-proposals/{id}/accept` exige idempotência, trava proposta/slot, recalcula autorização/eligibilidade, cria um `Booking=HELD`, marca a solicitação convertida e retorna ambos. Não existe `POST /bookings` avulso. Cancelamento exige motivo permitido e retorna efeito comercial; eventual efeito financeiro é uma operação separada e pode ficar pendente.

## Recebedor, pagamento e ledger — C1–C7

```http
POST /instructor/payment-recipient
GET  /instructor/payment-recipient
POST /bookings/{booking_id}/payment-intent
GET  /payments/{payment_id}
POST /payments/{payment_id}/refund-requests
GET  /instructor/transfers
GET  /me/financial-statement
POST /webhooks/payments/{provider}
GET  /admin/finance/platform-statement
GET  /admin/finance/reconciliation
POST /admin/finance/reconciliation/{record_id}/resolve
POST /admin/payments/{payment_id}/refunds
```

Browser/redirect não confirma pagamento. Endpoint de webhook recebe corpo bruto, verifica assinatura antes de interpretar, persiste `WebhookReceipt` idempotente e responde rapidamente. Toda mutação financeira confirmada gera `LedgerTransaction` balanceada; reembolso, chargeback e ajuste criam reversão/compensação vinculada.

A fundação não financeira da Fatia 8J expõe o equivalente
`POST /api/v1/payments/webhook/{provider}/`. Sem adaptador selecionado, assinatura válida e
configuração autorizada, responde `WEBHOOK_REJECTED`; o fake só pode ser resolvido em `TEST`.
Essa preparação não cria checkout público, não movimenta dinheiro e não substitui os contratos
financeiros/ledger exigidos antes da ativação real.

## Execução, disputa, suporte e reputação — D1–D3

```http
POST /bookings/{booking_id}/check-in
POST /bookings/{booking_id}/request-completion
POST /bookings/{booking_id}/confirm-completion
POST /bookings/{booking_id}/report-no-show
POST /bookings/{booking_id}/disputes
GET  /disputes/{dispute_id}
POST /disputes/{dispute_id}/evidence
POST /bookings/{booking_id}/reviews
GET  /reviews/{review_id}
POST /reviews/{review_id}/reports
POST /support-cases
GET  /support-cases/{case_id}
POST /support-cases/{case_id}/messages
```

Check-in não é homologação oficial. Evidências e mensagens de caso são privadas e têm tipos/tamanhos permitidos. Partes veem somente o subconjunto autorizado; nota interna e dados de terceiros são omitidos.

## Administração — por fase

No Django Admin, `POST /admin/discovery/instructorprofile/{uuid}/document-intake/`
recebe multipart `document`, `document_type` (`DRIVER_LICENSE` ou
`PROFESSIONAL_CREDENTIAL`), `owner_upload_authorized=on` e, quando aplicável,
`requirement_id`. Exige permissão de alteração do perfil, revisão profissional e
documental; abre ou reutiliza uma análise atribuída ao revisor, com vínculo à
solicitação verificada anterior. Os arquivos ficam em armazenamento privado,
passam pelo scanner e só podem ser vistos pelo revisor responsável com auditoria.
O envio não aprova a verificação nem publica o perfil. A análise administrativa
exige CNH e credenciamento limpos e aprovados individualmente; a publicação
continua sujeita às demais regras de elegibilidade, inclusive a UF.
Antes da decisão, o revisor atribuído pode remover um anexo pendente ou
bloqueado no mesmo formulário (`operation=remove`, `document_id`), com auditoria,
para reenviar o arquivo correto. Documentos já aprovados não podem ser removidos
por esse atalho.

```http
GET  /admin/instructor-applications
GET  /admin/instructor-applications/{application_id}
POST /admin/instructor-applications/{application_id}/request-information
POST /admin/instructor-applications/{application_id}/approve
POST /admin/instructor-applications/{application_id}/reject
POST /admin/instructors/{instructor_id}/suspend
POST /admin/instructors/{instructor_id}/reactivate
GET  /admin/documents/review-queue
POST /admin/documents/{document_id}/approve
POST /admin/documents/{document_id}/reject
GET  /admin/bookings
GET  /admin/payments
GET  /admin/disputes
POST /admin/disputes/{dispute_id}/resolve
GET  /admin/support-cases
POST /admin/support-cases/{case_id}/assign
POST /admin/support-cases/{case_id}/resolve
GET  /admin/audit-events
```

Toda decisão recebe motivo estruturado/texto seguro, versão esperada e MFA quando a matriz exigir. Acesso administrativo a documento completo e exportação são operações próprias, temporárias e auditadas.

## Privacidade — antes de produção

```http
POST /privacy/requests
GET  /privacy/requests/{request_id}
GET  /privacy/requests/{request_id}/export
POST /me/account-deactivation
```

`POST /privacy/requests` aceita titular autenticado ou canal externo com verificação posterior proporcional, é idempotente e retorna protocolo/status sem expor existência de conta. Exportação só existe após conclusão, com autenticação reforçada e artefato criptografado/temporário. Os contratos finais dependem da tabela de retenção e parecer de `OPEN-008`; confirmação/acesso simplificado são imediatos quando seguros e declaração completa observa o prazo legal de 15 dias. Eliminação não apaga ledger/auditoria/evidência legal isoladamente; executa anonimização, bloqueio ou retenção justificada por categoria e propaga a destinatários aplicáveis.

## Contrato OpenAPI e observabilidade

Cada operação documenta autenticação, papel/policy, request/response, erros de domínio, idempotência, rate limit, efeitos assíncronos e exemplos sem dado real. CI falha por schema inválido ou breaking change não versionada. Métricas usam nome da operação, status e duração; IDs/dados pessoais não viram label de alta cardinalidade.

## Demanda, matching e qualificação — extensão planejada

Rotas abaixo são contratos planejados e só existem após os respectivos gates:

```text
GET    /api/v1/marketplace/instructors
GET    /api/v1/marketplace/demand-aggregates
POST   /api/v1/student-demands
GET    /api/v1/student-demands/{id}
PATCH  /api/v1/student-demands/{id}
POST   /api/v1/student-demands/{id}/publish
POST   /api/v1/student-demands/{id}/cancel
GET    /api/v1/student-demands/{id}/matches

POST   /api/v1/instructor-candidates
GET    /api/v1/instructor-candidates/me/journey
PATCH  /api/v1/instructor-candidates/me/journey
GET    /api/v1/qualification/requirements

POST   /api/v1/admin/official-verifications
GET    /api/v1/admin/official-verifications/{id}
```

A resposta de match pode incluir distância aproximada, score e fatores permitidos, mas nunca endereço preciso, documentos, CPF, placa completa ou atributos usados apenas para controles internos. Endpoints administrativos exigem autorização por objeto, motivo/auditoria e MFA conforme sensibilidade.

## APIs previstas — jornada nacional

Namespaces planejados, sujeitos aos gates do plano: `/jurisdictions`, `/journey`, `/clinics`, `/health-professionals`, `/verification-sources`, `/regulatory-rules`, além dos endpoints existentes de marketplace/demanda. Endpoints públicos retornam apenas projeções minimizadas; evidências, documentos, coordenadas exatas e identificadores protegidos ficam em endpoints privados com autorização por objeto.

## Fundação SaaS do instrutor

`GET /api/v1/marketplace/instructor/saas-summary/?days=7|30|90` exige sessão e papel
`INSTRUCTOR`, atribui `FREE` idempotentemente e retorna plano, capacidades e métricas agregadas
dos eventos do marketplace. `GET /api/v1/marketplace/instructor/advanced-analytics/` comprova
autorização backend e responde `403 entitlement_required` sem a capacidade. Assinatura nunca
altera verificação, elegibilidade ou publicação.

`GET/POST /api/v1/marketplace/instructor/packages/` e
`PATCH /api/v1/marketplace/instructor/packages/{id}/` exigem a conta titular do
perfil. `GET` retorna plano efetivo, contagem/limite de pacotes ativos,
`available_categories` e `vehicle_available` do perfil titular para orientar o
formulário, além da lista com indicação de visibilidade. `POST/PATCH` aceitam
`categories` (lista de uma a cinco categorias distintas do perfil); `category`
continua aceito para clientes anteriores como categoria única. A resposta
inclui ambos, sendo `category` a primeira da lista. Validam 2/5/10 aulas,
preço total positivo, veículo e limite do plano dentro de transação com lock.
Ao atingir o limite, retornam `400 package_limit_reached`; não há exclusão nem
upgrade automático. `GET /api/v1/instructors/{id}/` inclui somente pacotes
ativos visíveis e somente suas categorias com oferta individual ativa, além dos cartões de
aulas individuais existentes. Pacote é oferta comercial, não comprovante de
aula oficial nem reserva/pagamento da plataforma.
