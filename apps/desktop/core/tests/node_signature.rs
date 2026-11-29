//! A manifest signed the way MARIS signs (Node.js crypto, Ed25519, SPKI DER key in base64) must
//! verify here. The values come from `node` when it is installed, else the test is skipped.
use std::process::Command;

#[test]
fn verifies_a_signature_made_by_node() {
    let script = r#"
const c = require('node:crypto');
const { publicKey, privateKey } = c.generateKeyPairSync('ed25519');
const m = JSON.stringify({ changelog: 'Mới', component: 'desktop', fileName: 'MARIS-Desktop-Setup-0.44.0.exe', format: 'maris-update/1', sha256: 'ab'.repeat(32), size: 10, version: '0.44.0' });
console.log(JSON.stringify({ key: publicKey.export({ format: 'der', type: 'spki' }).toString('base64'), m, sig: c.sign(null, Buffer.from(m), privateKey).toString('base64') }));
"#;
    let Ok(out) = Command::new("node").arg("-e").arg(script).output() else {
        eprintln!("node not found: skipped");
        return;
    };
    let v: serde_json::Value = serde_json::from_slice(&out.stdout).unwrap();
    let key = v["key"].as_str().unwrap().to_string();
    let u = maris_desktop_core::verify_offer(&[key], "0.43.0", "id", v["m"].as_str().unwrap(), v["sig"].as_str().unwrap()).unwrap();
    assert_eq!(u.version, "0.44.0");
}
