//! `bw-pages`: run the BrainWaves pages server.
//!
//! Settings come from the environment (handy in Docker):
//! - `BW_PAGES_PORT` (default 8095)
//! - `BW_PAGES_DATA` (default `./pages-data`): the published sites
//! - `BW_PAGES_KEY`: the key BrainWaves publishes with. If unset, one is generated on first
//!   start, saved in the data folder and printed.

use std::path::PathBuf;

use rand::Rng;

#[tokio::main]
async fn main() {
    let data =
        PathBuf::from(std::env::var("BW_PAGES_DATA").unwrap_or_else(|_| "pages-data".into()));
    std::fs::create_dir_all(&data).expect("create the data folder");
    let key = match std::env::var("BW_PAGES_KEY")
        .ok()
        .filter(|k| k.trim().len() >= 8)
    {
        Some(k) => k.trim().to_string(),
        None => {
            let file = data.join("publisher-key.txt");
            match std::fs::read_to_string(&file)
                .ok()
                .map(|k| k.trim().to_string())
                .filter(|k| k.len() >= 8)
            {
                Some(k) => k,
                None => {
                    let k: String = rand::thread_rng()
                        .sample_iter(&rand::distributions::Alphanumeric)
                        .take(32)
                        .map(char::from)
                        .collect();
                    std::fs::write(&file, &k).expect("save the publisher key");
                    k
                }
            }
        }
    };
    let port: u16 = std::env::var("BW_PAGES_PORT")
        .ok()
        .and_then(|p| p.parse().ok())
        .unwrap_or(8095);
    let state = bw_pages::AppState::load(bw_pages::Config {
        data: data.clone(),
        key: key.clone(),
    })
    .expect("load sites");
    let app = bw_pages::router(state);
    let addr = std::net::SocketAddr::from(([0, 0, 0, 0], port));
    println!("BrainWaves pages server on http://{addr}");
    println!("  data:          {}", data.display());
    println!("  publisher key: {key}   (enter it in BrainWaves → Share → Pages server)");
    let listener = tokio::net::TcpListener::bind(addr).await.expect("bind");
    let shutdown = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown)
        .await
        .expect("serve");
}
