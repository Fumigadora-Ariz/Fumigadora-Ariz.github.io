// Bloqueo del dispositivo al abrir la app: huella / PIN / patrón del celular,
// o Windows Hello (PIN, huella, cara) en las PC. Usa WebAuthn con el autenticador
// del propio equipo y "verificación de usuario" obligatoria. No hay límite de
// intentos propio: los maneja el sistema del equipo.

const CLAVE_CRED = 'fa.credencial';

function aleatorio(n) {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return a;
}
function aB64(buf) {
  return btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function deB64(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

/** true si el equipo tiene bloqueo (huella/PIN/Windows Hello) que WebAuthn puede usar. */
export async function bloqueoDisponible() {
  if (!window.PublicKeyCredential || !PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable) return false;
  try { return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch { return false; }
}

export function bloqueoConfigurado() {
  return !!localStorage.getItem(CLAVE_CRED);
}

export function olvidarBloqueo() {
  localStorage.removeItem(CLAVE_CRED);
}

/** Primera vez en este equipo: crea la credencial ligada al bloqueo del equipo. */
export async function configurarBloqueo() {
  const cred = await navigator.credentials.create({
    publicKey: {
      challenge: aleatorio(32),
      rp: { name: 'Fumigadora Ariz General', id: location.hostname },
      user: { id: aleatorio(16), name: 'Fumigadora Ariz', displayName: 'Fumigadora Ariz General' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
      hints: ['client-device'],
      timeout: 120000,
      attestation: 'none',
    },
  });
  localStorage.setItem(CLAVE_CRED, aB64(cred.rawId));
}

/** Pide el bloqueo del equipo. Devuelve true si se desbloqueó. */
export async function desbloquear() {
  const id = localStorage.getItem(CLAVE_CRED);
  if (!id) return false;
  const r = await navigator.credentials.get({
    publicKey: {
      challenge: aleatorio(32),
      rpId: location.hostname,
      // Solo el bloqueo de ESTE equipo: así en la PC va directo a Windows Hello,
      // sin la ventana previa de Chrome que ofrece usar un celular u otro administrador.
      allowCredentials: [{ type: 'public-key', id: deB64(id), transports: ['internal'] }],
      hints: ['client-device'],
      userVerification: 'required',
      timeout: 120000,
    },
  });
  // El equipo solo devuelve la respuesta si el usuario pasó su bloqueo (UV).
  const flags = new Uint8Array(r.response.authenticatorData)[32];
  return (flags & 0x04) !== 0;
}
