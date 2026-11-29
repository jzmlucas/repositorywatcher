use git2::{
    build::{CheckoutBuilder, RepoBuilder},
    Cred, FetchOptions, RemoteCallbacks, Repository, StatusOptions,
};
use reqwest::{header, Client, StatusCode};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use std::{
    env, fs,
    path::{Path, PathBuf},
};
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    Manager, WindowEvent,
};

const USER_AGENT: &str = concat!("RepositoryWatcher/", env!("CARGO_PKG_VERSION"));

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct RepositoryInfo {
    owner: String,
    name: String,
    full_name: String,
    html_url: String,
    clone_url: String,
    default_branch: String,
    description: Option<String>,
    avatar_url: Option<String>,
    is_private: bool,
    stars: u64,
    updated_at: Option<String>,
}

#[derive(Debug, Deserialize)]
struct ApiOwner {
    login: String,
    avatar_url: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct GithubAccount {
    login: String,
    avatar_url: Option<String>,
    html_url: String,
}

#[derive(Debug, Deserialize)]
struct ApiGithubAccount {
    login: String,
    avatar_url: Option<String>,
    html_url: String,
}

#[derive(Debug, Deserialize)]
struct ApiRepository {
    name: String,
    full_name: String,
    html_url: String,
    clone_url: String,
    default_branch: String,
    description: Option<String>,
    private: bool,
    stargazers_count: u64,
    updated_at: Option<String>,
    owner: ApiOwner,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ReleaseAsset {
    name: String,
    browser_download_url: String,
    size: u64,
    download_count: u64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ReleaseInfo {
    id: u64,
    tag_name: String,
    name: Option<String>,
    body: Option<String>,
    html_url: String,
    published_at: Option<String>,
    assets: Vec<ReleaseAsset>,
}

#[derive(Debug, Deserialize)]
struct ApiRelease {
    id: u64,
    tag_name: String,
    name: Option<String>,
    body: Option<String>,
    html_url: String,
    published_at: Option<String>,
    assets: Vec<ApiReleaseAsset>,
}

#[derive(Debug, Deserialize)]
struct ApiReleaseAsset {
    name: String,
    browser_download_url: String,
    size: u64,
    download_count: u64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct LatestCommit {
    sha: String,
    html_url: String,
    message: String,
    author: Option<String>,
    date: Option<String>,
}

#[derive(Debug, Deserialize)]
struct ApiCommitResponse {
    sha: String,
    html_url: String,
    commit: ApiCommitObject,
}

#[derive(Debug, Deserialize)]
struct ApiCommitObject {
    message: String,
    author: Option<ApiCommitAuthor>,
}

#[derive(Debug, Deserialize)]
struct ApiCommitAuthor {
    name: Option<String>,
    date: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct CommitSummary {
    sha: String,
    short_sha: String,
    message: String,
    author: String,
    timestamp: i64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct GitStatus {
    branch: String,
    local_commit: Option<String>,
    remote_commit: Option<String>,
    ahead: usize,
    behind: usize,
    working_tree_changes: usize,
    pending_commits: Vec<CommitSummary>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct CloneResult {
    path: String,
    branch: String,
    head: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct UpdateResult {
    status: GitStatus,
    updated: bool,
}

fn parse_github_url(raw: &str) -> Result<(String, String), String> {
    let parsed = url::Url::parse(raw.trim()).map_err(|_| {
        "URL inválida. Informe uma URL https://github.com/owner/repository.".to_string()
    })?;
    let host = parsed.host_str().unwrap_or_default().to_ascii_lowercase();
    if parsed.scheme() != "https"
        || (host != "github.com" && host != "www.github.com")
        || !parsed.username().is_empty()
        || parsed.password().is_some()
    {
        return Err("Somente URLs HTTPS do github.com são aceitas.".to_string());
    }
    let segments: Vec<&str> = parsed
        .path_segments()
        .map(|s| s.filter(|part| !part.is_empty()).collect())
        .unwrap_or_default();
    if segments.len() < 2 {
        return Err("A URL precisa conter o proprietário e o nome do repositório.".to_string());
    }
    let owner = segments[0].to_string();
    let name = segments[1].trim_end_matches(".git").to_string();
    let valid = |value: &str| {
        !value.is_empty()
            && value.len() <= 100
            && value
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.')
    };
    if !valid(&owner)
        || !valid(&name)
        || owner == "."
        || owner == ".."
        || name == "."
        || name == ".."
    {
        return Err(
            "O proprietário ou nome do repositório contém caracteres inválidos.".to_string(),
        );
    }
    Ok((owner, name))
}

fn github_client() -> Result<Client, String> {
    Client::builder()
        .user_agent(USER_AGENT)
        .build()
        .map_err(|e| format!("Não foi possível inicializar o cliente HTTP: {e}"))
}

async fn github_get<T: DeserializeOwned>(url: String, token: Option<String>) -> Result<T, String> {
    let client = github_client()?;
    let mut request = client
        .get(url)
        .header(header::ACCEPT, "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28");
    if let Some(value) = token.filter(|v| !v.trim().is_empty()) {
        request = request.bearer_auth(value.trim());
    }
    let response = request
        .send()
        .await
        .map_err(|e| format!("Falha de conexão com o GitHub: {e}"))?;
    let status = response.status();
    if !status.is_success() {
        let remaining = response
            .headers()
            .get("x-ratelimit-remaining")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("?")
            .to_string();
        if status == StatusCode::FORBIDDEN && remaining == "0" {
            return Err("Limite da API do GitHub atingido. Conecte sua conta nas Configurações para continuar com o limite autenticado.".to_string());
        }
        let body = response.text().await.unwrap_or_default();
        let detail: String = body.chars().take(220).collect();
        return Err(format!(
            "GitHub API retornou {status} (requisições restantes: {remaining}). {detail}"
        ));
    }
    response
        .json::<T>()
        .await
        .map_err(|e| format!("Resposta inesperada da API do GitHub: {e}"))
}

#[tauri::command]
async fn validate_github_token(token: String) -> Result<GithubAccount, String> {
    let token = token.trim();
    if token.is_empty() {
        return Err("Informe um token do GitHub.".to_string());
    }
    let account: ApiGithubAccount = github_get(
        "https://api.github.com/user".to_string(),
        Some(token.to_string()),
    )
    .await?;
    Ok(GithubAccount {
        login: account.login,
        avatar_url: account.avatar_url,
        html_url: account.html_url,
    })
}

async fn github_get_optional<T: DeserializeOwned>(
    url: String,
    token: Option<String>,
) -> Result<Option<T>, String> {
    let client = github_client()?;
    let mut request = client
        .get(url)
        .header(header::ACCEPT, "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28");
    if let Some(value) = token.filter(|v| !v.trim().is_empty()) {
        request = request.bearer_auth(value.trim());
    }
    let response = request
        .send()
        .await
        .map_err(|e| format!("Falha de conexão com o GitHub: {e}"))?;
    if response.status() == StatusCode::NOT_FOUND {
        return Ok(None);
    }
    let status = response.status();
    if !status.is_success() {
        let body = response.text().await.unwrap_or_default();
        let detail: String = body.chars().take(220).collect();
        return Err(format!("GitHub API retornou {status}. {detail}"));
    }
    response
        .json::<T>()
        .await
        .map(Some)
        .map_err(|e| format!("Resposta inesperada da API do GitHub: {e}"))
}

#[tauri::command]
async fn get_repository_info(url: String, token: Option<String>) -> Result<RepositoryInfo, String> {
    let (owner, name) = parse_github_url(&url)?;
    let api: ApiRepository = github_get(
        format!("https://api.github.com/repos/{owner}/{name}"),
        token,
    )
    .await?;
    Ok(RepositoryInfo {
        owner: api.owner.login,
        name: api.name,
        full_name: api.full_name,
        html_url: api.html_url,
        clone_url: api.clone_url,
        default_branch: api.default_branch,
        description: api.description,
        avatar_url: api.owner.avatar_url,
        is_private: api.private,
        stars: api.stargazers_count,
        updated_at: api.updated_at,
    })
}

#[tauri::command]
async fn get_latest_release(
    owner: String,
    name: String,
    token: Option<String>,
) -> Result<Option<ReleaseInfo>, String> {
    let api: Option<ApiRelease> = github_get_optional(
        format!("https://api.github.com/repos/{owner}/{name}/releases/latest"),
        token,
    )
    .await?;
    Ok(api.map(|release| ReleaseInfo {
        id: release.id,
        tag_name: release.tag_name,
        name: release.name,
        body: release.body,
        html_url: release.html_url,
        published_at: release.published_at,
        assets: release
            .assets
            .into_iter()
            .map(|asset| ReleaseAsset {
                name: asset.name,
                browser_download_url: asset.browser_download_url,
                size: asset.size,
                download_count: asset.download_count,
            })
            .collect(),
    }))
}

#[tauri::command]
async fn get_latest_commit(
    owner: String,
    name: String,
    branch: String,
    token: Option<String>,
) -> Result<LatestCommit, String> {
    let encoded_branch = urlencoding::encode(&branch);
    let api: ApiCommitResponse = github_get(
        format!("https://api.github.com/repos/{owner}/{name}/commits/{encoded_branch}"),
        token,
    )
    .await?;
    Ok(LatestCommit {
        sha: api.sha,
        html_url: api.html_url,
        message: api.commit.message,
        author: api.commit.author.as_ref().and_then(|a| a.name.clone()),
        date: api.commit.author.and_then(|a| a.date),
    })
}

fn git_callbacks(token: Option<String>) -> RemoteCallbacks<'static> {
    let mut callbacks = RemoteCallbacks::new();
    if let Some(token) = token.filter(|v| !v.trim().is_empty()) {
        callbacks.credentials(move |_url, username_from_url, _allowed| {
            Cred::userpass_plaintext(username_from_url.unwrap_or("x-access-token"), token.trim())
        });
    }
    callbacks
}

fn clone_repository_inner(
    clone_url: String,
    destination: String,
    token: Option<String>,
) -> Result<CloneResult, String> {
    let destination_path = PathBuf::from(&destination);
    if destination_path.exists() {
        return Err(
            "A pasta de destino já existe. Escolha outra pasta ou vincule o repositório existente."
                .to_string(),
        );
    }
    if let Some(parent) = destination_path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Não foi possível criar a pasta de destino: {e}"))?;
    }
    let mut fetch_options = FetchOptions::new();
    fetch_options.remote_callbacks(git_callbacks(token));
    let repository = RepoBuilder::new()
        .fetch_options(fetch_options)
        .clone(&clone_url, &destination_path)
        .map_err(|e| format!("Falha ao clonar repositório: {e}"))?;
    let branch = repository
        .head()
        .ok()
        .and_then(|h| h.shorthand().ok().map(str::to_string))
        .unwrap_or_else(|| "HEAD".to_string());
    let head = repository
        .head()
        .ok()
        .and_then(|h| h.target())
        .map(|oid| oid.to_string());
    Ok(CloneResult {
        path: destination_path.to_string_lossy().to_string(),
        branch,
        head,
    })
}

#[tauri::command]
async fn clone_repository(
    clone_url: String,
    destination: String,
    token: Option<String>,
) -> Result<CloneResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        clone_repository_inner(clone_url, destination, token)
    })
    .await
    .map_err(|e| format!("A operação de clone foi interrompida: {e}"))?
}

fn fetch_repository_inner(path: &str, token: Option<String>) -> Result<GitStatus, String> {
    let repository = Repository::open(path)
        .map_err(|e| format!("A pasta selecionada não é um repositório Git válido: {e}"))?;
    let mut remote = repository
        .find_remote("origin")
        .map_err(|_| "O repositório não possui um remoto chamado origin.".to_string())?;
    let mut fetch_options = FetchOptions::new();
    fetch_options.remote_callbacks(git_callbacks(token));
    remote
        .fetch(
            &["+refs/heads/*:refs/remotes/origin/*"],
            Some(&mut fetch_options),
            None,
        )
        .map_err(|e| format!("Falha ao buscar atualizações do remoto: {e}"))?;

    let head = repository
        .head()
        .map_err(|e| format!("Não foi possível identificar a branch local: {e}"))?;
    let branch = head.shorthand().unwrap_or("HEAD").to_string();
    let local_oid = head.target();
    let remote_ref_name = format!("refs/remotes/origin/{branch}");
    let remote_oid = repository
        .find_reference(&remote_ref_name)
        .ok()
        .and_then(|r| r.target());
    let (ahead, behind) = match (local_oid, remote_oid) {
        (Some(local), Some(remote)) => repository
            .graph_ahead_behind(local, remote)
            .unwrap_or((0, 0)),
        _ => (0, 0),
    };

    let mut status_options = StatusOptions::new();
    status_options
        .include_untracked(true)
        .recurse_untracked_dirs(true);
    let statuses = repository
        .statuses(Some(&mut status_options))
        .map_err(|e| format!("Falha ao verificar alterações locais: {e}"))?;
    let working_tree_changes = statuses
        .iter()
        .filter(|entry| !entry.status().is_empty())
        .count();

    let mut pending_commits = Vec::new();
    if let (Some(local), Some(remote)) = (local_oid, remote_oid) {
        let mut revwalk = repository.revwalk().map_err(|e| e.to_string())?;
        revwalk.push(remote).map_err(|e| e.to_string())?;
        revwalk.hide(local).map_err(|e| e.to_string())?;
        revwalk.set_sorting(git2::Sort::TIME).ok();
        for oid_result in revwalk.take(100) {
            let oid = oid_result.map_err(|e| e.to_string())?;
            let commit = repository.find_commit(oid).map_err(|e| e.to_string())?;
            let sha = oid.to_string();
            pending_commits.push(CommitSummary {
                short_sha: sha.chars().take(7).collect(),
                sha,
                message: commit
                    .summary()
                    .ok()
                    .flatten()
                    .unwrap_or("(sem mensagem)")
                    .to_string(),
                author: commit
                    .author()
                    .name()
                    .unwrap_or("Autor desconhecido")
                    .to_string(),
                timestamp: commit.time().seconds(),
            });
        }
    }

    Ok(GitStatus {
        branch,
        local_commit: local_oid.map(|oid| oid.to_string()),
        remote_commit: remote_oid.map(|oid| oid.to_string()),
        ahead,
        behind,
        working_tree_changes,
        pending_commits,
    })
}

#[tauri::command]
async fn fetch_repository(path: String, token: Option<String>) -> Result<GitStatus, String> {
    tauri::async_runtime::spawn_blocking(move || fetch_repository_inner(&path, token))
        .await
        .map_err(|e| format!("A verificação Git foi interrompida: {e}"))?
}

fn update_repository_inner(path: String, token: Option<String>) -> Result<UpdateResult, String> {
    let before = fetch_repository_inner(&path, token.clone())?;
    if before.working_tree_changes > 0 {
        return Err("Atualização bloqueada: existem alterações locais não commitadas. Faça commit ou backup antes de atualizar.".to_string());
    }
    if before.ahead > 0 {
        return Err("Atualização automática bloqueada: sua branch possui commits locais que não existem no remoto. Resolva a divergência manualmente.".to_string());
    }
    if before.behind == 0 {
        return Ok(UpdateResult {
            status: before,
            updated: false,
        });
    }
    let repository = Repository::open(&path).map_err(|e| e.to_string())?;
    let head = repository.head().map_err(|e| e.to_string())?;
    let branch = head.shorthand().unwrap_or("HEAD").to_string();
    let head_name = head
        .name()
        .map_err(|_| "Não foi possível identificar a referência da branch.".to_string())?
        .to_string();
    drop(head);
    let remote_ref = repository
        .find_reference(&format!("refs/remotes/origin/{branch}"))
        .map_err(|e| e.to_string())?;
    let target = remote_ref
        .target()
        .ok_or_else(|| "O remoto não possui um commit válido para essa branch.".to_string())?;
    let target_commit = repository.find_commit(target).map_err(|e| e.to_string())?;
    let mut checkout = CheckoutBuilder::new();
    checkout.safe();
    repository
        .checkout_tree(target_commit.as_object(), Some(&mut checkout))
        .map_err(|e| format!("Não foi possível preparar o fast-forward: {e}"))?;
    let mut local_ref = repository
        .find_reference(&head_name)
        .map_err(|e| e.to_string())?;
    local_ref
        .set_target(target, "Repository Watcher fast-forward update")
        .map_err(|e| format!("Não foi possível avançar a branch: {e}"))?;
    repository.set_head(&head_name).map_err(|e| e.to_string())?;
    let after = fetch_repository_inner(&path, token)?;
    Ok(UpdateResult {
        status: after,
        updated: true,
    })
}

#[tauri::command]
async fn update_repository(path: String, token: Option<String>) -> Result<UpdateResult, String> {
    tauri::async_runtime::spawn_blocking(move || update_repository_inner(path, token))
        .await
        .map_err(|e| format!("A atualização Git foi interrompida: {e}"))?
}

fn get_directory_size_inner(path: String) -> Result<u64, String> {
    let root = Path::new(&path);
    if !root.exists() {
        return Ok(0);
    }
    let mut total = 0_u64;
    let mut pending = vec![root.to_path_buf()];
    while let Some(current) = pending.pop() {
        let entries = match fs::read_dir(&current) {
            Ok(entries) => entries,
            Err(_) => continue,
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let metadata = match fs::symlink_metadata(&path) {
                Ok(metadata) => metadata,
                Err(_) => continue,
            };
            if metadata.file_type().is_symlink() {
                continue;
            }
            if metadata.is_dir() {
                pending.push(path);
            } else {
                total = total.saturating_add(metadata.len());
            }
        }
    }
    Ok(total)
}

#[tauri::command]
async fn get_directory_size(path: String) -> Result<u64, String> {
    tauri::async_runtime::spawn_blocking(move || get_directory_size_inner(path))
        .await
        .map_err(|e| format!("O cálculo do tamanho foi interrompido: {e}"))?
}

fn detect_local_version_inner(path: String) -> Result<Option<String>, String> {
    let root = Path::new(&path);
    // For this app, the desktop release version is authoritative. The root
    // package.json is the frontend workspace manifest and can lag behind it.
    for manifest in [root.join("src-tauri/Cargo.toml"), root.join("Cargo.toml")] {
        if let Ok(contents) = fs::read_to_string(manifest) {
            if let Ok(value) = contents.parse::<toml::Value>() {
                if value
                    .get("package")
                    .and_then(|package| package.get("name"))
                    .and_then(toml::Value::as_str)
                    == Some("repository-watcher")
                {
                    if let Some(version) = value
                        .get("package")
                        .and_then(|package| package.get("version"))
                        .and_then(toml::Value::as_str)
                    {
                        return Ok(Some(version.to_string()));
                    }
                }
            }
        }
    }

    let package_json = root.join("package.json");
    if package_json.exists() {
        if let Ok(contents) = fs::read_to_string(package_json) {
            if let Ok(value) = serde_json::from_str::<serde_json::Value>(&contents) {
                if let Some(version) = value.get("version").and_then(|v| v.as_str()) {
                    return Ok(Some(version.to_string()));
                }
            }
        }
    }
    for file in ["Cargo.toml", "pyproject.toml"] {
        let manifest = root.join(file);
        if manifest.exists() {
            if let Ok(contents) = fs::read_to_string(manifest) {
                if let Ok(value) = contents.parse::<toml::Value>() {
                    let version = if file == "Cargo.toml" {
                        value.get("package").and_then(|p| p.get("version"))
                    } else {
                        value.get("project").and_then(|p| p.get("version"))
                    };
                    if let Some(version) = version.and_then(|v| v.as_str()) {
                        return Ok(Some(version.to_string()));
                    }
                }
            }
        }
    }
    for file in ["VERSION", "version.txt"] {
        let candidate = root.join(file);
        if candidate.exists() {
            if let Ok(contents) = fs::read_to_string(candidate) {
                let version = contents.trim();
                if !version.is_empty() {
                    return Ok(Some(version.to_string()));
                }
            }
        }
    }
    Ok(None)
}

#[tauri::command]
async fn detect_local_version(path: String) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || detect_local_version_inner(path))
        .await
        .map_err(|e| format!("A detecção de versão foi interrompida: {e}"))?
}

#[tauri::command]
fn open_path(path: String) -> Result<(), String> {
    let target = Path::new(&path);
    if !target.exists() || !target.is_dir() {
        return Err(format!("A pasta não existe ou não está acessível: {path}"));
    }

    #[cfg(windows)]
    {
        std::process::Command::new("explorer.exe")
            .arg(target)
            .spawn()
            .map(|_| ())
            .map_err(|error| {
                format!("Não foi possível abrir a pasta no Explorador de Arquivos: {error}")
            })
    }
    #[cfg(not(windows))]
    {
        let _ = target;
        Err("Abrir uma pasta local está disponível apenas no Windows.".to_string())
    }
}

#[tauri::command]
fn get_default_download_directory() -> Result<String, String> {
    let profile = env::var("USERPROFILE")
        .or_else(|_| env::var("HOME"))
        .map_err(|_| "Não foi possível identificar a pasta do usuário do Windows.".to_string())?;
    let path = PathBuf::from(profile).join("Documents").join("GitHub");
    fs::create_dir_all(&path).map_err(|e| format!("Não foi possível criar a pasta padrão: {e}"))?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
fn get_github_token() -> Result<Option<String>, String> {
    #[cfg(windows)]
    {
        let entry =
            keyring::Entry::new("com.jzmlucas.repositorywatcher", "github-token").map_err(|e| {
                format!("Não foi possível acessar o Gerenciador de Credenciais do Windows: {e}")
            })?;
        match entry.get_password() {
            Ok(value) => Ok(Some(value)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(error) => Err(format!("Não foi possível ler o token salvo: {error}")),
        }
    }
    #[cfg(not(windows))]
    {
        Ok(None)
    }
}

#[tauri::command]
fn set_github_token(token: Option<String>) -> Result<(), String> {
    #[cfg(windows)]
    {
        let entry =
            keyring::Entry::new("com.jzmlucas.repositorywatcher", "github-token").map_err(|e| {
                format!("Não foi possível acessar o Gerenciador de Credenciais do Windows: {e}")
            })?;
        match token.filter(|value| !value.trim().is_empty()) {
            Some(value) => entry
                .set_password(value.trim())
                .map_err(|e| format!("Não foi possível salvar o token: {e}")),
            None => match entry.delete_credential() {
                Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
                Err(error) => Err(format!("Não foi possível remover o token: {error}")),
            },
        }
    }
    #[cfg(not(windows))]
    {
        let _ = token;
        Err("O armazenamento seguro de credenciais está disponível na versão Windows.".to_string())
    }
}

fn setup_tray<R: tauri::Runtime>(app: &tauri::App<R>) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", "Abrir Repository Watcher", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Sair", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &quit])?;
    let icon = tauri::image::Image::from_bytes(include_bytes!("../icons/32x32.png"))
        .expect("ícone de bandeja válido");
    let tray = TrayIconBuilder::new()
        .icon(icon)
        .tooltip("Repository Watcher")
        .menu(&menu)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "show" => {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.show();
                    let _ = window.set_focus();
                }
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .build(app)?;
    app.manage(tray);
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_sql::Builder::default().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(
            tauri_plugin_autostart::Builder::new()
                .app_name("Repository Watcher")
                .args(["--minimized"])
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            get_repository_info,
            get_latest_release,
            get_latest_commit,
            clone_repository,
            fetch_repository,
            update_repository,
            get_directory_size,
            detect_local_version,
            get_default_download_directory,
            open_path,
            get_github_token,
            set_github_token,
            validate_github_token
        ])
        .setup(|app| {
            setup_tray(app)?;
            if let Some(window) = app.get_webview_window("main") {
                let start_minimized = env::args().any(|argument| argument == "--minimized");
                if start_minimized {
                    let _ = window.hide();
                }
                let window_to_hide = window.clone();
                window.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                        let _ = window_to_hide.hide();
                    }
                });
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("erro ao executar Repository Watcher");
}

#[cfg(test)]
mod tests {
    use super::{
        clone_repository_inner, github_get, github_get_optional, parse_github_url,
        update_repository_inner,
    };
    use git2::{Commit, Repository, RepositoryInitOptions, Signature};
    use std::{
        fs,
        io::{Read, Write},
        net::TcpListener,
        path::{Path, PathBuf},
        sync::atomic::{AtomicU64, Ordering},
        thread,
        time::{SystemTime, UNIX_EPOCH},
    };

    static TEMP_DIRECTORY_COUNTER: AtomicU64 = AtomicU64::new(0);

    struct TestDirectory(PathBuf);

    impl TestDirectory {
        fn new() -> Self {
            let timestamp = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let counter = TEMP_DIRECTORY_COUNTER.fetch_add(1, Ordering::Relaxed);
            let path = std::env::temp_dir().join(format!(
                "repository-watcher-test-{}-{timestamp}-{counter}",
                std::process::id(),
            ));
            fs::create_dir_all(&path).unwrap();
            Self(path)
        }

        fn join(&self, path: &str) -> PathBuf {
            self.0.join(path)
        }
    }

    impl Drop for TestDirectory {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn create_commit(repository: &Repository, file_name: &str, content: &str, message: &str) {
        let workdir = repository.workdir().unwrap();
        fs::write(workdir.join(file_name), content).unwrap();
        let mut index = repository.index().unwrap();
        index.add_path(Path::new(file_name)).unwrap();
        index.write().unwrap();
        let tree_id = index.write_tree().unwrap();
        let tree = repository.find_tree(tree_id).unwrap();
        let signature = Signature::now("Repository Watcher Test", "test@example.com").unwrap();
        let parents = repository
            .head()
            .ok()
            .and_then(|head| head.peel_to_commit().ok())
            .into_iter()
            .collect::<Vec<Commit>>();
        let parent_refs = parents.iter().collect::<Vec<_>>();
        repository
            .commit(
                Some("HEAD"),
                &signature,
                &signature,
                message,
                &tree,
                &parent_refs,
            )
            .unwrap();
    }

    fn create_remote_and_clone(root: &TestDirectory, clone_name: &str) -> PathBuf {
        let source_path = root.join("source");
        let mut options = RepositoryInitOptions::new();
        options.initial_head("main");
        let source = Repository::init_opts(&source_path, &options).unwrap();
        create_commit(&source, "README.md", "base\n", "Initial commit");

        let remote_path = root.join("remote.git");
        let remote = Repository::init_bare(&remote_path).unwrap();
        drop(remote);
        let remote_path_string = remote_path.to_string_lossy().to_string();
        let mut source_remote = source.remote("origin", &remote_path_string).unwrap();
        source_remote
            .push(&["refs/heads/main:refs/heads/main"], None)
            .unwrap();
        drop(source_remote);
        drop(source);

        let remote = Repository::open_bare(&remote_path).unwrap();
        remote.set_head("refs/heads/main").unwrap();
        drop(remote);

        let clone_path = root.join(clone_name);
        let cloned = super::clone_repository_inner(
            remote_path_string,
            clone_path.to_string_lossy().to_string(),
            None,
        )
        .unwrap();
        assert_eq!(cloned.branch, "main");
        clone_path
    }

    fn start_http_response(
        status: u16,
        reason: &'static str,
        body: &'static str,
    ) -> (String, thread::JoinHandle<()>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let worker = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut request = [0_u8; 1024];
            let _ = stream.read(&mut request).unwrap();
            write!(
                stream,
                "HTTP/1.1 {status} {reason}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len(),
            )
            .unwrap();
        });
        (format!("http://{address}/api"), worker)
    }

    #[test]
    fn accepts_standard_github_url() {
        let result = parse_github_url("https://github.com/owner/project").unwrap();
        assert_eq!(result, ("owner".to_string(), "project".to_string()));
    }

    #[test]
    fn accepts_git_suffix_and_extra_path() {
        let result = parse_github_url("https://github.com/owner/project.git/tree/main").unwrap();
        assert_eq!(result, ("owner".to_string(), "project".to_string()));
    }

    #[test]
    fn rejects_non_github_hosts() {
        assert!(parse_github_url("https://example.com/owner/project").is_err());
    }

    #[test]
    fn rejects_missing_repository() {
        assert!(parse_github_url("https://github.com/owner").is_err());
    }

    #[test]
    fn reports_github_api_status_and_message_for_failed_requests() {
        let (url, worker) =
            start_http_response(403, "Forbidden", r#"{"message":"Resource not accessible"}"#);

        let result = tauri::async_runtime::block_on(github_get::<serde_json::Value>(url, None));
        worker.join().unwrap();

        let error = result.unwrap_err();
        assert!(error.contains("GitHub API retornou 403 Forbidden"));
        assert!(error.contains("Resource not accessible"));
    }

    #[test]
    fn treats_a_missing_optional_release_as_no_release() {
        let (url, worker) = start_http_response(404, "Not Found", r#"{"message":"Not Found"}"#);

        let result =
            tauri::async_runtime::block_on(github_get_optional::<serde_json::Value>(url, None));
        worker.join().unwrap();

        assert!(result.unwrap().is_none());
    }

    #[test]
    fn clone_rejects_an_existing_destination_without_changing_it() {
        let temp = TestDirectory::new();
        let destination = temp.join("existing");
        fs::create_dir_all(&destination).unwrap();
        let marker = destination.join("keep.txt");
        fs::write(&marker, "preserve").unwrap();

        let error = clone_repository_inner(
            "unused".to_string(),
            destination.to_string_lossy().to_string(),
            None,
        )
        .unwrap_err();

        assert!(error.contains("A pasta de destino já existe"));
        assert_eq!(fs::read_to_string(marker).unwrap(), "preserve");
    }

    #[test]
    fn update_rejects_uncommitted_working_tree_changes() {
        let temp = TestDirectory::new();
        let clone_path = create_remote_and_clone(&temp, "dirty-clone");
        let repository = Repository::open(&clone_path).unwrap();
        let initial_head = repository.head().unwrap().target().unwrap();
        fs::write(clone_path.join("README.md"), "local edit\n").unwrap();

        let error =
            update_repository_inner(clone_path.to_string_lossy().to_string(), None).unwrap_err();

        assert!(error.contains("existem alterações locais não commitadas"));
        assert_eq!(
            Repository::open(&clone_path)
                .unwrap()
                .head()
                .unwrap()
                .target(),
            Some(initial_head)
        );
    }

    #[test]
    fn update_rejects_commits_that_exist_only_in_the_local_branch() {
        let temp = TestDirectory::new();
        let clone_path = create_remote_and_clone(&temp, "ahead-clone");
        let repository = Repository::open(&clone_path).unwrap();
        create_commit(
            &repository,
            "local.txt",
            "local commit\n",
            "Local-only commit",
        );
        let local_head = repository.head().unwrap().target().unwrap();

        let error =
            update_repository_inner(clone_path.to_string_lossy().to_string(), None).unwrap_err();

        assert!(error.contains("commits locais que não existem no remoto"));
        assert_eq!(
            Repository::open(&clone_path)
                .unwrap()
                .head()
                .unwrap()
                .target(),
            Some(local_head)
        );
    }

    #[cfg(windows)]
    #[test]
    fn github_token_commands_round_trip_and_remove_blank_tokens_without_touching_windows_credentials(
    ) {
        use super::{get_github_token, set_github_token};
        use keyring::{
            credential::{CredentialApi, CredentialBuilderApi, CredentialPersistence},
            set_default_credential_builder, Credential, Error,
        };
        use std::{
            collections::HashMap,
            sync::{Mutex, OnceLock},
        };

        static STORE: OnceLock<Mutex<HashMap<(String, String), Vec<u8>>>> = OnceLock::new();

        struct TestCredential {
            service: String,
            user: String,
        }

        impl CredentialApi for TestCredential {
            fn set_secret(&self, secret: &[u8]) -> keyring::Result<()> {
                STORE
                    .get_or_init(Default::default)
                    .lock()
                    .unwrap()
                    .insert((self.service.clone(), self.user.clone()), secret.to_vec());
                Ok(())
            }

            fn get_secret(&self) -> keyring::Result<Vec<u8>> {
                STORE
                    .get_or_init(Default::default)
                    .lock()
                    .unwrap()
                    .get(&(self.service.clone(), self.user.clone()))
                    .cloned()
                    .ok_or(Error::NoEntry)
            }

            fn delete_credential(&self) -> keyring::Result<()> {
                STORE
                    .get_or_init(Default::default)
                    .lock()
                    .unwrap()
                    .remove(&(self.service.clone(), self.user.clone()))
                    .map(|_| ())
                    .ok_or(Error::NoEntry)
            }

            fn as_any(&self) -> &dyn std::any::Any {
                self
            }
        }

        struct TestCredentialBuilder;

        impl CredentialBuilderApi for TestCredentialBuilder {
            fn build(
                &self,
                _target: Option<&str>,
                service: &str,
                user: &str,
            ) -> keyring::Result<Box<Credential>> {
                Ok(Box::new(TestCredential {
                    service: service.to_string(),
                    user: user.to_string(),
                }))
            }

            fn as_any(&self) -> &dyn std::any::Any {
                self
            }

            fn persistence(&self) -> CredentialPersistence {
                CredentialPersistence::ProcessOnly
            }
        }

        STORE.get_or_init(Default::default).lock().unwrap().clear();
        set_default_credential_builder(Box::new(TestCredentialBuilder));

        assert_eq!(get_github_token().unwrap(), None);
        set_github_token(Some("  test-token  ".to_string())).unwrap();
        assert_eq!(get_github_token().unwrap(), Some("test-token".to_string()));
        set_github_token(Some("   ".to_string())).unwrap();
        assert_eq!(get_github_token().unwrap(), None);
    }
}
