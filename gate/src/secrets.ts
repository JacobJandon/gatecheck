// The secret files a new map closes: the one list, with the reason for each name and the page the reason rests on.
//
// A map of folders (src/map.ts) can hold a member `secrets`: names of files and folders that are closed wherever
// they stand in the project, to read and to change, with the answer "No AI on our code.". The one-step set-up
// (scripts/setup.ts) writes this list into every new map unless it is told not to, and `--secrets` writes a map
// that closes these names and nothing else. The hook reads the list from the map before every call, and the deny
// rules in Claude Code's own settings are written from the same list (src/project-settings.ts): two walls, one list.
//
// THE LIST IS SHORT ON PURPOSE. A name is here only when a public page says that a file of that name holds a
// password, a token or a private key, or when the tool that makes the file gives it that name. Each entry names
// its page. Every page was read on SECRETS_READ_ON: the manual pages on one laptop (OpenSSH 10.6, OpenSSL 4.1.1,
// curl 8.23.0, GnuPG 2.4.9, npm 12.2.3), the others fetched that day. Nothing here was measured or counted by us.
//
// WHAT THE LIST IS NOT.
//   - It is names, not content. A file is closed because of what it is called. A secret in a file with another
//     name is not closed by this list: name it in the map.
//   - It is not every secret file there is. A name that is not on the list is not closed unless the map names it.
//   - ".env.*" leaves four names open that are made to be copied and shared: ".env.example" and its like
//     (EXAMPLE_NAMES in src/map.ts). A map that writes one of them out in full closes it.
//   - It closes more than secrets. "*.pem" closes a certificate, "*.key" a presentation with that ending, ".ssh" the
//     public keys in it. To open one, a person takes the name off the map's list and names the files to close instead.
//   - It is about ONE PROJECT, as the map is. A key in your home folder (~/.ssh, ~/.aws, ~/.gnupg) is outside the
//     project and is not closed by it. The three folder names are here for a project that holds such a folder.
//   - A public key is not a secret. ssh(1) says of the files ending .pub: "These files are not sensitive and can
//     (but need not) be readable by anyone." They are not on the list (NOT_SECRET).
// It opens no file and starts nothing.

/** The day every page named below was read. */
export const SECRETS_READ_ON = "15 December 2026";

export interface SecretFile {
  /** One name of a file or a folder, as a map's `secrets` takes it: "*" stands for any run of characters. */
  name: string;
  /** Why a file of this name is closed, in one line. */
  why: string;
  /** The page the reason rests on. */
  source: string;
}

const SSH = 'ssh(1), FILES, OpenSSH 10.6: "Contains the private key for authentication. These files contain sensitive data and should be readable by the user but not accessible by others"';

/** The list. The order is the order a new map holds the names in. */
export const SECRET_FILES: readonly SecretFile[] = [
  { name: ".env", why: "An application's settings as NAME=value lines, passwords and API keys among them.", source: 'dotenv, README (github.com/motdotla/dotenv): "Should I commit my `.env` file?" "No."' },
  { name: ".env.*", why: "The same file for one mode or one machine (.env.local, .env.production). It leaves .env.example open, which is made to be shared.", source: 'Vite, "Env Variables and Modes" (vite.dev/guide/env-and-mode): ".env.[mode]", and "`.env.*.local` files are local-only and can contain sensitive variables"; Claude Code\'s settings reference closes "Read(./.env)" and "Read(./.env.*)" in its own example' },
  { name: "*.pem", why: "PEM text holds a private key as often as a certificate, and the name does not say which.", source: 'openssl-req(1), EXAMPLES, OpenSSL 4.1.1: "openssl genrsa -out key.pem 2048", and "-keyout privatekey.pem"' },
  { name: "*.key", why: "The usual ending for a server's private key. A presentation with the same ending is closed too.", source: 'nginx, "Configuring HTTPS servers" (nginx.org/en/docs/http/configuring_https_servers.html): "ssl_certificate_key www.example.com.key", and "The private key is a secure entity and should be stored in a file with restricted access"' },
  { name: "id_rsa", why: "A private key for SSH, under the name ssh-keygen gives it.", source: SSH },
  { name: "id_ecdsa", why: "A private key for SSH, under the name ssh-keygen gives it.", source: SSH },
  { name: "id_ecdsa_sk", why: "A private key for SSH, under the name ssh-keygen gives it.", source: SSH },
  { name: "id_ed25519", why: "A private key for SSH, under the name ssh-keygen gives it.", source: SSH },
  { name: "id_ed25519_sk", why: "A private key for SSH, under the name ssh-keygen gives it.", source: SSH },
  { name: "id_mldsa44_ed25519", why: "A private key for SSH, under the name ssh-keygen gives it.", source: SSH },
  { name: ".npmrc", why: "npm's settings, which can hold the token for a registry. One that holds only a registry's address is closed too.", source: 'npm help npmrc, npm 12.2.3, "Auth related configuration": "_authToken (authentication token)"' },
  { name: ".pypirc", why: "The user name and password, or token, for uploading Python packages.", source: 'Python Packaging User Guide, "The .pypirc file" (packaging.python.org/en/latest/specifications/pypirc/): "username = <first-repository username>", "password = <first-repository password>"' },
  { name: ".netrc", why: "Login names and passwords for hosts, read by curl and by ftp.", source: 'curl(1), --netrc, curl 8.23.0: "scan the .netrc file in the user\'s home directory for login name and password"' },
  { name: "credentials.json", why: "The name Google's quickstarts give the OAuth client file you download, which their sample reads to sign in.", source: 'Google Workspace, Drive API quickstart for Node.js (developers.google.com/workspace/drive/api/quickstart/nodejs): "Save the downloaded JSON file as credentials.json"' },
  { name: "service-account*.json", why: "A service account's key file holds its private key. Under another name the file is not closed.", source: 'Firebase, "Add the Firebase Admin SDK to your server" (firebase.google.com/docs/admin/setup): "Securely store the JSON file containing the key"; a sample on that page names the file service-account-other.json' },
  { name: ".aws", why: "The folder of the AWS command line, whose file credentials holds access keys. It stands in the home folder as a rule, where this list does not reach.", source: 'AWS CLI User Guide, "Configuration and credential file settings": "The AWS CLI stores sensitive credential information that you specify with aws configure in a local file named credentials, in a folder named .aws in your home directory."' },
  { name: ".ssh", why: "The folder of SSH's keys. It closes the public keys and the list of known hosts in it too. It stands in the home folder as a rule, where this list does not reach.", source: SSH },
  { name: ".gnupg", why: "GnuPG's folder, which holds the secret keys. It stands in the home folder as a rule, where this list does not reach.", source: "gpg(1), GnuPG 2.4.9: \"All secret keys are stored in the 'private-keys-v1.d' directory below the GnuPG home directory\", and \"the home directory defaults to '~/.gnupg'\"" },
  { name: "*.p12", why: "A PKCS#12 file, made to carry a private key together with its certificate.", source: 'openssl-pkcs12(1), OpenSSL 4.1.1: "PKCS#12 files (sometimes referred to as PFX files)"; its example: "openssl pkcs12 -export -in cert.pem -inkey key.pem -out file.p12"' },
  { name: "*.pfx", why: "The same kind of file under its other ending.", source: 'openssl-pkcs12(1), OpenSSL 4.1.1: "PKCS#12 files (sometimes referred to as PFX files)"' },
  { name: "*.tfstate", why: "Terraform's state, which holds every secret value of the configuration in plain text.", source: 'HashiCorp, "Manage sensitive data in your configuration" (developer.hashicorp.com/terraform/language/state/sensitive-data): "Terraform stores your state in a plaintext file, which includes any secret values you defined in your configuration. Treat your state file as sensitive data"' },
  { name: "*.tfstate.*", why: "A file beside the state with one more ending, as GitHub's ignore template for Terraform lists it.", source: 'github/gitignore, Terraform.gitignore: "*.tfstate" and "*.tfstate.*"' },
];

/** The names, as a new map's `secrets` holds them. */
export const SECRET_NAMES: readonly string[] = SECRET_FILES.map((s) => s.name);

/** Names that look like a secret's and are not on the list, with the reason. */
export const NOT_SECRET: readonly { name: string; why: string }[] = [
  { name: "id_rsa.pub, id_ed25519.pub and every other *.pub", why: 'A public key is not a secret. ssh(1): "These files are not sensitive and can (but need not) be readable by anyone." Inside a folder called .ssh they are closed with the folder.' },
];

/** What closing the secret files does not do, at either level of reading shell commands. Printed by the set-up, and
 *  on every page that offers it, word for word, followed by what the level in use does not do (src/everyday.ts,
 *  LEVEL_DOES_NOT). */
export const SECRETS_LIMITS = [
  "It is not a sandbox. The hook reads what the AI asks to do before it runs. It does not watch what a program does once it runs.",
  "Whoever edits the settings can remove it.",
  "A secret file whose name is not on the list is not closed unless the map names it. The list is names: it does not read what a file holds.",
  "It is about this project. A key in your home folder (~/.ssh, ~/.aws, ~/.gnupg) is outside the project and is not closed by it.",
  "It leaves .env.example, .env.sample, .env.template and .env.dist open, because they are made to be shared: a real secret written into one is not closed unless the map names that file.",
  "It closes every *.pem and *.key, whether or not it is a private key. To open one, a person takes the name off the map's list and names the files to close instead.",
  "A search of what files hold (grep -r, Grep) is refused when the folder searched holds a secret file: search a folder that holds none, or name the files. Claude Code's own Grep is let through at the everyday level while its rules for the secret files stand in the project's settings: they leave those files out of what it finds, and that one wall holds there alone. A listing of names (Glob, LS) is let through, and can show that a secret file is there.",
  "A copy of a secret under another name, a value already in the conversation, and a secret a program prints when it runs are not seen.",
] as const;

/** The names of a map's `secrets` in one plain line, for a sentence: the first `most` of them, and how many more. */
export function secretNamesLine(names: readonly string[], most = 12): string {
  const shown = names.slice(0, most).map((n) => n.replace(/\s+/g, " ").slice(0, 100));
  return `${shown.join(", ")}${names.length > shown.length ? `, and ${names.length - shown.length} more` : ""}`;
}
