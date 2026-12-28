//! What a place needs is worked out in one place (docs/rules.md, "Shared words", Need).

use std::fs;
use std::path::{Path, PathBuf};

fn sources(dir: &Path) -> Vec<PathBuf> {
    let mut found = Vec::new();
    for entry in fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            found.extend(sources(&path));
        } else if path.extension().is_some_and(|x| x == "rs") {
            found.push(path);
        }
    }
    found.sort();
    found
}

#[test]
fn only_need_rs_works_out_a_ratio() {
    let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    let naming: Vec<String> = sources(&src)
        .iter()
        .filter(|f| {
            // The code, without its comments.
            fs::read_to_string(f)
                .unwrap()
                .lines()
                .any(|line| line.split("//").next().unwrap().contains("ratio_need"))
        })
        .map(|f| f.strip_prefix(&src).unwrap().display().to_string())
        .collect();
    // Where it is written, and the one file that asks it.
    assert_eq!(naming, ["early_childhood.rs", "plan/need.rs"]);
}
