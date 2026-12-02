use crate::download::installed_verified;
use crate::http::{HttpClient, HttpResponse, NativeHttpRequest};
use crate::platform;
use crate::player::{PlayerCancellation, PlayerManager, PlayerOpenRequest, PlayerStatus};
use crate::server::{ServerHandle, ServerManager, ServerStartRequest};
use crate::update::{take_pending_update_result, UpdateInfo, UpdateManager, UpdateResult};
use std::sync::{Arc, Mutex};
use tauri::State;

async fn run_server<F>(
    state: Arc<Mutex<ServerManager>>,
    operation: F,
) -> Result<ServerHandle, String>
where
    F: FnOnce(&mut ServerManager) -> ServerHandle + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(move || {
        let mut manager = state
            .lock()
            .map_err(|_| "server state lock failed".to_string())?;
        Ok(operation(&mut manager))
    })
    .await
    .map_err(|error| format!("server worker failed: {error}"))?
}

#[tauri::command]
pub fn health() -> &'static str {
    "ok"
}

#[tauri::command]
pub fn target_platform() -> Result<platform::TargetPlatform, String> {
    platform::current()
}

#[tauri::command]
pub async fn server_start(
    request: ServerStartRequest,
    state: State<'_, Arc<Mutex<ServerManager>>>,
) -> Result<ServerHandle, String> {
    run_server(Arc::clone(state.inner()), move |manager| {
        manager.start(request)
    })
    .await
}

#[tauri::command]
pub async fn server_stop(
    state: State<'_, Arc<Mutex<ServerManager>>>,
) -> Result<ServerHandle, String> {
    run_server(Arc::clone(state.inner()), |manager| manager.stop()).await
}

#[tauri::command]
pub async fn server_status(
    state: State<'_, Arc<Mutex<ServerManager>>>,
) -> Result<ServerHandle, String> {
    run_server(Arc::clone(state.inner()), |manager| manager.status()).await
}

#[tauri::command]
pub async fn server_update(
    state: State<'_, Arc<Mutex<ServerManager>>>,
) -> Result<ServerHandle, String> {
    run_server(Arc::clone(state.inner()), |manager| manager.update()).await
}

#[cfg(test)]
mod tests {
    use super::{run_server, ServerManager};
    use crate::server::{ServerConfig, ServerError, ServerMode, ServerStartRequest, ServerStatus};
    use std::sync::{Arc, Mutex};
    use std::thread::{self, ThreadId};

    #[test]
    fn start_and_update_work_runs_off_calling_thread() {
        let caller = thread::current().id();
        let workers = Arc::new(Mutex::new(Vec::<ThreadId>::new()));
        let workers_in_launcher = Arc::clone(&workers);
        let temp = tempfile::tempdir().expect("temp directory");
        let manager = ServerManager::with_launcher(ServerConfig::new(temp.path()), move |_| {
            workers_in_launcher
                .lock()
                .expect("worker IDs")
                .push(thread::current().id());
            Err(ServerError::Launch("stop after thread check".to_string()))
        });
        let state = Arc::new(Mutex::new(manager));

        let handles = tauri::async_runtime::block_on(async {
            let started = run_server(Arc::clone(&state), |manager| {
                manager.start(ServerStartRequest {
                    mode: ServerMode::Embedded,
                    origin: None,
                })
            })
            .await?;
            let updated = run_server(state, |manager| manager.update()).await?;
            Ok::<Vec<_>, String>(vec![started, updated])
        })
        .expect("worker results");

        assert!(handles
            .iter()
            .all(|handle| handle.status == ServerStatus::Error));
        let workers = workers.lock().expect("worker IDs");
        assert_eq!(workers.len(), 2);
        assert!(workers.iter().all(|worker| *worker != caller));
    }
}

#[tauri::command]
pub async fn native_http(
    request: NativeHttpRequest,
    state: State<'_, HttpClient>,
) -> Result<HttpResponse, String> {
    let client = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || client.request(request))
        .await
        .map_err(|error| format!("HTTP worker failed: {error}"))?
}

#[tauri::command]
pub async fn native_http_clear_cookies(
    url: String,
    state: State<'_, HttpClient>,
) -> Result<(), String> {
    let client = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || client.clear_cookies(&url))
        .await
        .map_err(|error| format!("HTTP worker failed: {error}"))?
}

#[tauri::command]
pub async fn server_pin_version() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let target = platform::current()?;
        Ok(platform::asset_for(target).map_err(|error| error.to_string())?.version)
    })
    .await
    .map_err(|error| format!("pin version worker failed: {error}"))?
}

#[tauri::command]
pub async fn server_binary_installed() -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let target = platform::current()?;
        let asset = platform::asset_for(target).map_err(|error| error.to_string())?;
        installed_verified(asset).map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| format!("binary state worker failed: {error}"))?
}

async fn run_player<F>(
    state: Arc<Mutex<PlayerManager>>,
    operation: F,
) -> Result<PlayerStatus, String>
where
    F: FnOnce(&mut PlayerManager) -> PlayerStatus + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(move || {
        let mut manager = state
            .lock()
            .map_err(|_| "player state lock failed".to_string())?;
        Ok(operation(&mut manager))
    })
    .await
    .map_err(|error| format!("player worker failed: {error}"))?
}

#[tauri::command]
pub async fn player_open(
    request: PlayerOpenRequest,
    state: State<'_, Arc<Mutex<PlayerManager>>>,
    cancellation: State<'_, PlayerCancellation>,
) -> Result<PlayerStatus, String> {
    let generation = cancellation.cancel();
    run_player(Arc::clone(state.inner()), move |manager| {
        manager.open_at(request, generation)
    })
    .await
}

#[tauri::command]
pub async fn player_pause(
    state: State<'_, Arc<Mutex<PlayerManager>>>,
) -> Result<PlayerStatus, String> {
    run_player(Arc::clone(state.inner()), |manager| manager.pause()).await
}

#[tauri::command]
pub async fn player_control(
    action: String,
    state: State<'_, Arc<Mutex<PlayerManager>>>,
) -> Result<PlayerStatus, String> {
    run_player(Arc::clone(state.inner()), move |manager| match manager.control(&action) {
        Ok(status) => status,
        Err(_) => manager.status(),
    })
    .await
}

#[tauri::command]
pub async fn player_stop(
    state: State<'_, Arc<Mutex<PlayerManager>>>,
    cancellation: State<'_, PlayerCancellation>,
) -> Result<PlayerStatus, String> {
    let generation = cancellation.cancel();
    run_player(Arc::clone(state.inner()), move |manager| {
        manager.stop_at(generation)
    })
    .await
}

#[tauri::command]
pub async fn player_status(
    state: State<'_, Arc<Mutex<PlayerManager>>>,
) -> Result<PlayerStatus, String> {
    run_player(Arc::clone(state.inner()), |manager| manager.status()).await
}

async fn run_update<R, F>(state: Arc<Mutex<UpdateManager>>, operation: F) -> Result<R, String>
where
    R: Send + 'static,
    F: FnOnce(&mut UpdateManager) -> Result<R, crate::update::UpdateError> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(move || {
        let mut manager = state
            .lock()
            .map_err(|_| "update state lock failed".to_string())?;
        Ok(operation(&mut manager).map_err(|error| error.to_string())?)
    })
    .await
    .map_err(|error| format!("update worker failed: {error}"))?
}

#[tauri::command]
pub fn update_supported() -> bool {
    crate::update::updates_are_automatic()
}

#[tauri::command]
pub async fn update_check(
    info: UpdateInfo,
    state: State<'_, Arc<Mutex<UpdateManager>>>,
) -> Result<Option<UpdateInfo>, String> {
    run_update(Arc::clone(state.inner()), move |manager| {
        manager.check(&info)
    })
    .await
}

#[tauri::command]
pub async fn update_download(
    info: UpdateInfo,
    state: State<'_, Arc<Mutex<UpdateManager>>>,
) -> Result<UpdateInfo, String> {
    run_update(Arc::clone(state.inner()), move |manager| {
        manager.download(&info)
    })
    .await
}

#[tauri::command]
pub async fn update_apply(
    info: UpdateInfo,
    state: State<'_, Arc<Mutex<UpdateManager>>>,
    app: tauri::AppHandle,
) -> Result<(), String> {
    let result = run_update(Arc::clone(state.inner()), move |manager| {
        manager.apply(&info)
    })
    .await;
    if result.is_ok() {
        app.exit(0);
    }
    result
}

fn native_crash_path() -> std::path::PathBuf {
    std::env::temp_dir().join("omp-native-crash.txt")
}

fn scrub_native(text: &str) -> String {
    let mut out = String::new();
    for line in text.lines() {
        if line.to_ascii_lowercase().contains("magnet:?") || line.to_ascii_lowercase().contains("bearer ") {
            out.push_str("[скрыто]\n");
        } else {
            out.push_str(line);
            out.push('\n');
        }
    }
    if out.len() > 4000 {
        let mut end = 4000;
        while end > 0 && !out.is_char_boundary(end) {
            end -= 1;
        }
        out.truncate(end);
    }
    out
}

pub fn install_native_crash_hook() {
    let prev = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let _ = std::fs::write(native_crash_path(), scrub_native(&format!("{info}")));
        prev(info);
    }));
}

#[tauri::command]
pub fn take_native_crashes() -> String {
    let path = native_crash_path();
    let text = std::fs::read_to_string(&path).unwrap_or_default();
    let _ = std::fs::remove_file(path);
    text
}

#[tauri::command]
pub async fn update_pending_result() -> Result<Option<UpdateResult>, String> {
    tauri::async_runtime::spawn_blocking(take_pending_update_result)
        .await
        .map_err(|error| format!("update result worker failed: {error}"))
}
