#[cfg(target_os = "windows")]
use std::process::Command;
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

#[tauri::command]
fn app_launch_target(file_path: String) -> Result<(), String> {
    let launch_path = file_path.trim();
    if launch_path.is_empty() {
        return Err("Launch path is empty.".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        Command::new("cmd")
            .arg("/C")
            .arg("start")
            .arg("")
            .arg(launch_path)
            .spawn()
            .map_err(|error| format!("Failed to launch target: {error}"))?;
        return Ok(());
    }

    #[allow(unreachable_code)]
    Err("Launching apps is only supported on Windows in this build.".to_string())
}

#[cfg(target_os = "windows")]
fn escape_powershell_literal(input: &str) -> String {
    input.replace('\'', "''")
}

#[tauri::command]
fn app_extract_icon_data_url(file_path: String, size: Option<u32>) -> Result<String, String> {
    #[cfg(target_os = "windows")]
    {
        let target_path = file_path.trim();
        if target_path.is_empty() {
            return Err("File path is empty.".to_string());
        }

        let icon_size = size.unwrap_or(512).clamp(64, 1024);
        let escaped_path = escape_powershell_literal(target_path);
        let script = format!(
            r#"
$ErrorActionPreference = 'Stop'
$path = '{escaped_path}'
if (-not (Test-Path -LiteralPath $path)) {{
  throw 'File not found.'
}}
Add-Type -AssemblyName System.Drawing
$icon = [System.Drawing.Icon]::ExtractAssociatedIcon($path)
if ($null -eq $icon) {{
  throw 'No icon found for file.'
}}
$source = $icon.ToBitmap()
$target = New-Object System.Drawing.Bitmap({icon_size}, {icon_size})
$graphics = [System.Drawing.Graphics]::FromImage($target)
$graphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
$graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
$graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
$graphics.Clear([System.Drawing.Color]::Transparent)
$graphics.DrawImage($source, 0, 0, {icon_size}, {icon_size})
$memory = New-Object System.IO.MemoryStream
$target.Save($memory, [System.Drawing.Imaging.ImageFormat]::Png)
$graphics.Dispose()
$target.Dispose()
$source.Dispose()
$icon.Dispose()
[Convert]::ToBase64String($memory.ToArray())
"#
        );

        let output = Command::new("powershell")
            .arg("-NoProfile")
            .arg("-NonInteractive")
            .arg("-ExecutionPolicy")
            .arg("Bypass")
            .arg("-Command")
            .arg(script)
            .output()
            .map_err(|error| format!("Failed to run icon extraction script: {error}"))?;

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            let message = if stderr.is_empty() {
                "Icon extraction script failed.".to_string()
            } else {
                format!("Icon extraction script failed: {stderr}")
            };
            return Err(message);
        }

        let base64_png = String::from_utf8_lossy(&output.stdout).trim().to_string();
        if base64_png.is_empty() {
            return Err("Icon extraction returned empty output.".to_string());
        }

        return Ok(format!("data:image/png;base64,{base64_png}"));
    }

    #[allow(unreachable_code)]
    Err("Icon extraction is only supported on Windows in this build.".to_string())
}

#[cfg(target_os = "windows")]
fn remove_window_halo(hwnd: windows::Win32::Foundation::HWND) {
    use std::ffi::c_void;

    use windows::Win32::Graphics::Dwm::{
        DwmSetWindowAttribute, DWMSBT_NONE, DWMWA_BORDER_COLOR, DWMWA_CAPTION_COLOR,
        DWMWA_COLOR_NONE, DWMWA_SYSTEMBACKDROP_TYPE, DWMWA_TRANSITIONS_FORCEDISABLED,
        DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_DONOTROUND,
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
            app_launch_target,
            app_extract_icon_data_url,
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
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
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
