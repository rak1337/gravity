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
    for line in stdin.lock().lines().map_while(Result::ok) {
        if line.trim().is_empty() {
            continue;
        }
        let _ = writeln!(out, "{}", gravity_core::protocol::handle(&line));
    }
}
