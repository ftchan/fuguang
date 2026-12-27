fn main() {
    println!("cargo:rerun-if-changed=icons");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=src/bookmark_webview.m");
        println!("cargo:rustc-link-lib=framework=WebKit");
        cc::Build::new()
            .file("src/bookmark_webview.m")
            .flag("-fobjc-arc")
            .flag("-fblocks")
            .compile("bookmark_webview");
    }
    tauri_build::build()
}
