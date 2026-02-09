use tauri::Manager;

#[tauri::command]
fn app_minimize(window: tauri::Window) -> Result<(), String> {
  window.minimize().map_err(|error| error.to_string())
}

#[tauri::command]
fn app_toggle_maximize(window: tauri::Window) -> Result<(), String> {
  let maximized = window.is_maximized().map_err(|error| error.to_string())?;
  if maximized {
    window.unmaximize().map_err(|error| error.to_string())
  } else {
    window.maximize().map_err(|error| error.to_string())
  }
}

#[tauri::command]
fn app_close(window: tauri::Window) -> Result<(), String> {
  window.close().map_err(|error| error.to_string())
}

#[cfg(target_os = "windows")]
fn remove_window_halo(hwnd: windows::Win32::Foundation::HWND) {
  use std::ffi::c_void;

  use windows::Win32::Graphics::Dwm::{
    DwmSetWindowAttribute,
    DWMSBT_NONE,
    DWMWA_BORDER_COLOR,
    DWMWA_CAPTION_COLOR,
    DWMWA_COLOR_NONE,
    DWMWA_SYSTEMBACKDROP_TYPE,
    DWMWA_TRANSITIONS_FORCEDISABLED,
    DWMWA_WINDOW_CORNER_PREFERENCE,
    DWMWCP_DONOTROUND,
  };

  unsafe {
    let color_none: u32 = DWMWA_COLOR_NONE;
    let no_round = DWMWCP_DONOTROUND;
    let no_backdrop = DWMSBT_NONE;
    let disable_transitions: i32 = 1;

    let _ = DwmSetWindowAttribute(
      hwnd,
      DWMWA_BORDER_COLOR,
      &color_none as *const u32 as *const c_void,
      std::mem::size_of::<u32>() as u32,
    );

    let _ = DwmSetWindowAttribute(
      hwnd,
      DWMWA_CAPTION_COLOR,
      &color_none as *const u32 as *const c_void,
      std::mem::size_of::<u32>() as u32,
    );

    let _ = DwmSetWindowAttribute(
      hwnd,
      DWMWA_WINDOW_CORNER_PREFERENCE,
      &no_round as *const _ as *const c_void,
      std::mem::size_of_val(&no_round) as u32,
    );

    let _ = DwmSetWindowAttribute(
      hwnd,
      DWMWA_SYSTEMBACKDROP_TYPE,
      &no_backdrop as *const _ as *const c_void,
      std::mem::size_of_val(&no_backdrop) as u32,
    );

    let _ = DwmSetWindowAttribute(
      hwnd,
      DWMWA_TRANSITIONS_FORCEDISABLED,
      &disable_transitions as *const i32 as *const c_void,
      std::mem::size_of::<i32>() as u32,
    );

  }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .invoke_handler(tauri::generate_handler![
      app_minimize,
      app_toggle_maximize,
      app_close,
    ])
    .on_window_event(|window, event| {
      #[cfg(target_os = "windows")]
      if let tauri::WindowEvent::Focused(_) = event {
        if let Ok(hwnd) = window.hwnd() {
          remove_window_halo(hwnd);
        }
      }
    })
    .plugin(tauri_plugin_store::Builder::default().build())
    .setup(|app| {
      if let Some(main_window) = app.get_webview_window("main") {
        let _ = main_window.set_decorations(false);
        let _ = main_window.set_shadow(false);
        #[cfg(target_os = "windows")]
        if let Ok(hwnd) = main_window.hwnd() {
          remove_window_halo(hwnd);
        }
      }

      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}
