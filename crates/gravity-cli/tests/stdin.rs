//! One answer per line on stdin, whatever the line holds.
use std::io::Write;
use std::process::{Command, Stdio};

#[test]
fn a_line_that_is_not_utf8_does_not_stop_the_rest() {
    let mut child = Command::new(env!("CARGO_BIN_EXE_gravity"))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut stdin = child.stdin.take().unwrap();
    stdin.write_all(b"\xff\n\n{\"op\":\"units\"}\r\n").unwrap();
    drop(stdin);
    let out = String::from_utf8(child.wait_with_output().unwrap().stdout).unwrap();
    let lines: Vec<_> = out.lines().collect();
    assert_eq!(lines.len(), 2, "{out}");
    assert!(lines[0].contains("not UTF-8"), "{out}");
    assert!(lines[1].starts_with(r#"{"ok":true"#), "{out}");
}
