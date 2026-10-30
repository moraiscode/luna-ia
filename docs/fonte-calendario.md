# Fonte Calendário — CFN

Calendário de eventos do CFN (`calendario.cfn.org.br`, WordPress + The Events Calendar).
Usado pela Luna via intenção `calendario` e pela homepage da intranet (widget de eventos).

## API

`https://calendario.cfn.org.br/wp-json/tribe/events/v1/events`

| Parâmetro | Uso |
|---|---|
| `?start_date=YYYY-MM-DD` | Filtra a partir de uma data |
| `?per_page=50` | Máx. por página |
| `?categories=N` | Filtra por ID de categoria |

### Cores das categorias

| Categoria | Cor (hex) | Cor do texto (WCAG) |
|---|---|---|
| Reunião | `#039a84` | `#fff` |
| Plenária | `#2d3680` | `#fff` |
| Fiscalização | `#eb7f27` | `#000` |
| Ética/CEP | `#9b59b6` | `#fff` |
| Tomada de Contas | `#009999` | `#fff` |
| Formação Profissional | `#73b02f` | `#000` |
| Comunicação | `#f39b20` | `#000` |
| Relações Institucionais | `#666666` | `#fff` |
| Ações da Gestão | `#072a5b` | `#fff` |
| Sem categoria | `#333366` | `#fff` |

Função `pickTextColor(bg)` em `web/public/js/calendario.js`: usa WCAG 2.1 relative luminance
(`Y = 0.2126R + 0.7152G + 0.0722B`) — retorna `#000` se Y ≥ 0,5, senão `#fff`.

## Como a Luna consome

`luna/server.js` — `fetchCalendarDigest()` busca os próximos 7 dias (`per_page=10`),
formata um digest `📅 Próximos eventos…` e inclui no prompt. Cache de 10 min.

- Intenção: palavras-chave (evento/agenda/calendário/programação/semana/hoje/amanhã/reunião/…)
- Resposta inclui `contexto: ["calendario"]`
- Timeout de 5 s por fetch; falha silenciosa

## Widget calendário na homepage

`web/public/calendario.html` (iframe) + `web/public/js/calendario.js`:
- Busca eventos da semana (`start_date=segunda` … `end_date=domingo`)
- Renderiza em grid responsivo com círculo da categoria
- Atualização diária (inline script no `index.html` no final do `<body>`)
- Estilos WCAG (contraste nas cores)

## Manutenção

- Se a cor de uma categoria mudar no WordPress, atualizar a tabela acima e no JS.
- Se a URL base do calendário mudar, atualizar em:
  - `luna/server.js` (`CALENDAR_URL`)
  - `web/public/js/calendario.js`
- A API é pública (sem auth), apenas leitura.

## Ver também

- `luna/docs/fonte-institucional.md` — dados da diretoria/comissões/conselheiros
- `luna/server.js` — backend que consome a API
- `web/public/js/calendario.js` — widget da homepage