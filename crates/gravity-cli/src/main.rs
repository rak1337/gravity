//! `gravity '{"op":"sr.kinematics","gamma":10}'` or pipe newline-delimited requests on stdin.
use std::io::{BufRead, Write};

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if !args.is_empty() {
        println!("{}", gravity_core::protocol::handle(&args.join(" ")));
        return;
    }
    let stdin = std::io::stdin();
    let mut out = std::io::stdout().lock();
    for line in stdin.lock().split(b'\n').map_while(Result::ok) {
        let answer = match std::str::from_utf8(&line) {
            Ok(text) if text.trim().is_empty() => continue,
            Ok(text) => gravity_core::protocol::handle(text),
            Err(_) => {
                r#"{"ok":false,"error":{"kind":"invalid","message":"Request is not UTF-8"}}"#.into()
            }
        };
        let _ = writeln!(out, "{answer}");
    }
}
