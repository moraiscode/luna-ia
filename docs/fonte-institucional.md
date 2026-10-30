# Fonte Institucional — CFN

Dados estruturados da diretoria, comissões, conselheiros, colaboradores e equipe do CFN,
extraídos do site oficial (`cfn.org.br`, WordPress) e servidos pela Luna via intenção `institucional`.

## Como atualizar

```powershell
# No diretório raiz do projeto (C:\Users\ASUS\Documents\MEGA\intranet)
python luna/api/gerar-indice-institucional.py
# -> atualiza luna/api/indice-institucional.json
```

O script consulta as páginas via REST API (`/wp-json/wp/v2/pages?slug=<slug>`):

| Seção | Slug |
|---|---|
| Diretoria | `diretoria-2` |
| Comissões | `comissoes-2` |
| Conselheiros | `efetivos-e-suplentes-2` |
| Colaboradores | `colaboradores-3` |
| Equipe | `quem-e-quem` |

Se alguma slug mudar no site, atualize o dicionário `SLUGS` no script.

## Estrutura do JSON

`luna/api/indice-institucional.json`:

```json
{
  "diretoria":       [{"cargo","nome","crn"}],
  "comissoes":       [{"nome","sigla","coordenador","membros":[{"nome","crn"}]}],
  "conselheiros":    {"efetivos":[{"nome","crn"}],"suplentes":[...]},
  "colaboradores":   [{"nome","crn"}],
  "equipe":          [{"area","responsavel","email"}]
}
```

## Como o backend Luna consome

`luna/server.js` carrega o JSON na inicialização. A função `detectIntents()` reconhece
palavras-chave (diretoria/presidente/conselheiro/comissão/coordenador/ouvidoria/equipe/…)
e `institucionalBlock()` injeta apenas as seções relevantes no prompt.

Resposta inclui `contexto: ["institucional"]`.

## Particularidades do parser

O script faz **parse por tag HTML**, não por texto puro — porque algumas páginas
(especialmente conselheiros) têm CVs longos que "vazam" nomes se parseado como texto.

- Diretoria e Comissões: `<h2>` (título + cargo)
- Conselheiros/Colaboradores: `<h3>` no formato `Nome<br>(CRN-…)`
- Equipe: `<p><strong>Área</strong><br>Responsável<br>email</p>`
- Comissões: coordenador extraído de `<strong>Coordenador</strong>` dentro do `<p>` do membro

## CI automatizado

`.gitlab-ci.yml` tem job `atualiza-indice-institucional` (agendado 1×/semana, domingo 06h BRT).
Gera o índice e commita direto na branch se houver mudança. Também pode ser disparado manualmente
via GitLab UI (CI/CD → Jobs → Run pipeline → `atualiza-indice-institucional`).

## Snapshot (12/10/2026)

- **Diretoria:** Presidente Manuela Dolinsky (CRN-4/97100275); Vice Alexsandro Wosniaki;
  Diretora-secretária Risoneide Calazans; Diretor-tesoureiro Fernando Marcello Nunes.
- **Comissões (coord.):** Fiscalização (Ana Luiza Sander Scarparo); Ética Profissional
  (Amélia Borba Costa Reis); Tomada de Contas (Ícaro Ribeiro Cazumbá da Silva);
  Formação Profissional (Lewestter Melchior de Lima); Comunicação (Miriam Nardi);
  Relações Institucionais e Governamentais (Fernando Marcello Nunes Pereira).
- **Conselheiros:** 9 efetivos + 9 suplentes.
- **Equipe:** 13 setores com e-mail de contato.

## Ver também

- `luna/docs/fonte-calendario.md` — calendário de eventos do CFN
- `luna/server.js` — backend que consome os índices
- `luna/api/gerar-indice-institucional.py` — script gerador