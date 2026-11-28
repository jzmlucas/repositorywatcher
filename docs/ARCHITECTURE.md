# Arquitetura — Repository Watcher

## 1. Objetivo

O Repository Watcher é um aplicativo desktop Windows para manter uma lista persistente de repositórios GitHub, clonar projetos para diretórios escolhidos e identificar novas releases e commits remotos.

O produto separa três conceitos:

1. **Cadastro remoto:** metadados e estado de um repositório no GitHub.
2. **Clone local:** cópia Git que existe em uma pasta do computador.
3. **Versão distribuída:** release publicada pelo projeto, que pode ou não corresponder ao código-fonte local.

Uma tag ou um commit novo não é tratado automaticamente como um instalador disponível.

## 2. Stack

| Camada | Tecnologia | Responsabilidade |
|---|---|---|
| Desktop | Tauri 2 | Janela, bandeja, permissões e integração nativa |
| UI | React + TypeScript | Painéis, formulários e experiência do usuário |
| Build frontend | Vite | Desenvolvimento e bundle web |
| Estilo | Tailwind CSS + CSS | Design system GitHub Dark |
| Backend | Rust | Operações locais e integração de sistema |
| Git | libgit2 (`git2`) | Clone, fetch, status, commits e fast-forward |
| HTTP | reqwest | GitHub REST API |
| Banco | SQLite | Repositórios, configurações, eventos e migrações |
| Credenciais | Windows Credential Manager (`keyring`) | Token GitHub privado |

## 3. Limites de responsabilidade

### Frontend

- Renderiza o estado persistido.
- Solicita operações nativas por comandos Tauri.
- Não executa comandos shell arbitrários.
- Não guarda o token GitHub em localStorage ou no SQLite.
- Solicita confirmação antes de remover um cadastro ou aplicar atualização.

### Backend Rust

- Valida URLs GitHub.
- Consulta a API do GitHub.
- Clona e faz fetch usando libgit2.
- Calcula o tamanho de diretórios sem seguir links simbólicos.
- Detecta versões em manifests conhecidos.
- Executa fast-forward somente quando a árvore de trabalho está limpa e a branch local não tem commits exclusivos.
- Guarda tokens no Credential Manager do Windows.

### SQLite

O banco local é carregado por `tauri-plugin-sql` e evolui por migrações numeradas. O arquivo é criado no diretório de dados do aplicativo gerenciado pelo plugin.

Tabelas principais:

- `repositories`: cadastro, localização, versão, commits e estado de sincronização.
- `repository_events`: eventos detectados com chave única para idempotência.
- `settings`: preferências não secretas, como diretório padrão.
- `schema_migrations`: controle de versão do schema.

## 4. Fluxo de cadastro

```mermaid
sequenceDiagram
    actor User
    participant UI as React UI
    participant Native as Rust / Tauri
    participant GH as GitHub API
    participant Git as libgit2
    participant DB as SQLite

    User->>UI: Cola URL do repositório
    UI->>Native: get_repository_info(url)
    Native->>Native: Valida host, owner e repo
    Native->>GH: GET /repos/{owner}/{repo}
    GH-->>Native: Metadados e branch padrão
    Native-->>UI: RepositoryInfo
    UI->>Native: get_latest_commit + get_latest_release
    Native->>GH: Consultas REST
    GH-->>Native: Commit e release (se existir)
    Native-->>UI: Snapshot remoto
    opt Clonar agora
        UI->>Native: clone_repository(url, destino)
        Native->>Git: Clone HTTPS
        Git-->>Native: Clone concluído
        Native-->>UI: Caminho e HEAD local
    end
    UI->>DB: Persiste cadastro e snapshot inicial
    DB-->>UI: Cadastro salvo
```

O snapshot inicial é gravado sem criar evento de atualização. Assim, o usuário não recebe um alerta de novidade para o estado que já existia no momento do cadastro.

## 5. Monitoramento

- O frontend agenda uma verificação periódica enquanto o processo está ativo.
- A frequência padrão por repositório é de cinco minutos.
- O timer acorda a cada minuto e verifica quais repositórios já venceram seu intervalo.
- Repositórios pausados são ignorados.
- Consultas REST obtêm o commit mais recente da branch monitorada e a última release.
- Clones locais fazem `fetch` para calcular `ahead`, `behind` e alterações de working tree.
- Eventos usam `event_key` único para evitar duplicidade.
- A janela pode ser ocultada na bandeja; o processo e o timer continuam ativos.

O MVP utiliza polling. Não depende de webhooks instalados em cada repositório.

## 6. Estratégia de atualização segura

A ação Atualizar não equivale a um `git pull` irrestrito.

1. Faz fetch do remoto.
2. Conta alterações locais e commits exclusivos locais.
3. Bloqueia a operação se houver alterações não commitadas.
4. Bloqueia a operação se a branch local tiver commits que não existem no remoto.
5. Se a branch estiver apenas atrás, avança a referência local para o commit remoto e executa checkout seguro.
6. Se não houver commits pendentes, não modifica a pasta.

Esse fluxo reduz o risco de sobrescrever trabalho local. Ainda assim, backups são recomendados antes de operações Git relevantes.

## 7. Detecção de versão

A detecção procura, nesta ordem:

1. `package.json` → `version`.
2. `Cargo.toml` → `[package].version`.
3. `pyproject.toml` → `[project].version`.
4. `VERSION`.
5. `version.txt`.

A comparação SemVer é feita no frontend. Se não houver versão legível, o aplicativo mostra o hash do commit local. Não infere uma versão a partir de uma tag sem associação comprovada.

## 8. Segurança

- Aceita somente HTTPS em `github.com`/`www.github.com`.
- Valida owner e repository antes de chamar a API.
- Não executa scripts de projetos clonados.
- Usa `reqwest` e libgit2, não constrói comandos shell a partir de entrada do usuário.
- Token é salvo no Credential Manager do Windows via `keyring`.
- O token não é escrito em logs ou no banco SQLite.
- A interface solicita apenas as permissões Tauri necessárias.
- O scanner de tamanho não segue symlinks, evitando ciclos e leituras fora da árvore pretendida.

## 9. Limitações conhecidas do MVP

- Pull Requests ainda não são monitorados.
- Tags alcançáveis podem ser trazidas pelo fetch Git, mas ainda não possuem uma timeline própria na UI.
- Intervalo individual está no schema, mas a configuração por linha ainda não está exposta.
- Não há instalação automática de assets de releases.
- Não há updater automático do próprio app.
- O monitoramento exige que o processo esteja ativo; a bandeja não é um serviço Windows independente.
- O build Windows e o instalador precisam ser produzidos pelo pipeline Windows ou em uma máquina Windows com o toolchain Tauri.

## 10. Próximas evoluções

- Monitoramento de tags e Pull Requests.
- ETag / If-Modified-Since e política de cache REST.
- Controle de rate limit e backoff persistente.
- Fila de sincronização concorrente com limite configurável.
- Configuração individual do intervalo.
- Vinculação de executáveis instalados a releases.
- Atualizador assinado do próprio aplicativo.
- Empacotamento portátil e checksum SHA-256.
- Exportação/importação de workspace.
- Testes de integração automatizados com repositórios locais temporários.
