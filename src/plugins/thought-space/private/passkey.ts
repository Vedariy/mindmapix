// SPDX-License-Identifier: Apache-2.0
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { decodeFirst } from 'cborg';
import { check, decode, digest, encode, random, readJson, utf8 } from './bytes';

const algorithm = -49; // ML-DSA-65, RFC 9964 (COSE AKP)
export interface Binding {
  id: string;
  origin: string;
  publicKey: string;
  prfInput: string;
}

export function available() {
  return !!(
    window.isSecureContext &&
    window.top === window &&
    globalThis.crypto?.subtle &&
    window.PublicKeyCredential &&
    typeof navigator.credentials?.get === 'function' &&
    typeof navigator.credentials?.create === 'function'
  );
}

async function verifyContext(
  c: PublicKeyCredential,
  challenge: string,
  data: Uint8Array,
  registration: boolean,
) {
  const client = readJson(c.response.clientDataJSON);
  check(
    c.type === 'public-key' &&
      c.id === encode(new Uint8Array(c.rawId)) &&
      client.type === (registration ? 'webauthn.create' : 'webauthn.get') &&
      client.challenge === challenge &&
      client.origin === location.origin &&
      !client.crossOrigin &&
      !client.topOrigin &&
      data.length >= (registration ? 55 : 37),
  );
  check(encode(data.subarray(0, 32)) === encode(await digest(utf8(location.hostname))));
  const flags = data[32];
  check((flags & 5) === 5 && !!(flags & 64) === registration);
  check(!(flags & 16) || flags & 8); // BS implies BE
}

export async function register(signal: AbortSignal): Promise<Binding> {
  check(available());
  const challenge = random();
  const userId = random();
  const key = (await navigator.credentials.create({
    signal,
    publicKey: {
      challenge,
      rp: { name: 'MindMapix', id: location.hostname },
      user: { id: userId, name: 'MindMapix ' + encode(userId).slice(0, 8), displayName: 'Личное' },
      pubKeyCredParams: [{ type: 'public-key', alg: algorithm }],
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      extensions: { prf: {} },
      attestation: 'none',
    },
  })) as PublicKeyCredential | null;
  signal.throwIfAborted();
  check(key && key.getClientExtensionResults().prf?.enabled === true);
  const response = key.response as AuthenticatorAttestationResponse;
  const data = new Uint8Array(response.getAuthenticatorData());
  await verifyContext(key, encode(challenge), data, true);
  // authData = rpIdHash | flags | counter | AAGUID | id length | id | COSE | extensions?
  const length = data[53] * 256 + data[54];
  check(length && length <= 1023 && encode(data.subarray(55, 55 + length)) === key.id);
  const [cose, rest] = decodeFirst(data.subarray(55 + length), {
    useMaps: true,
    strict: true,
    allowIndefinite: false,
    rejectDuplicateMapKeys: true,
  });
  check(!!rest.length === !!(data[32] & 128));
  check(cose instanceof Map && cose.size === 3 && cose.get(1) === 7 && cose.get(3) === algorithm);
  const pub = cose.get(-1);
  check(pub instanceof Uint8Array && pub.length === ml_dsa65.lengths.publicKey);
  return {
    id: key.id,
    publicKey: encode(pub),
    prfInput: encode(random()),
    origin: location.origin,
  };
}

export async function authenticate(binding: Binding, signal: AbortSignal) {
  check(available() && location.origin === binding.origin);
  const challenge = random();
  const key = (await navigator.credentials.get({
    signal,
    publicKey: {
      challenge,
      rpId: location.hostname,
      userVerification: 'required',
      allowCredentials: [{ type: 'public-key', id: decode(binding.id) }],
      extensions: { prf: { eval: { first: decode(binding.prfInput, 32) } } },
    },
  })) as PublicKeyCredential | null;
  signal.throwIfAborted();
  check(key && key.id === binding.id);
  const response = key.response as AuthenticatorAssertionResponse;
  const data = new Uint8Array(response.authenticatorData);
  await verifyContext(key, encode(challenge), data, false);
  const message = new Uint8Array(data.length + 32);
  message.set(data);
  message.set(await digest(response.clientDataJSON), data.length);
  check(
    ml_dsa65.verify(
      new Uint8Array(response.signature),
      message,
      decode(binding.publicKey, ml_dsa65.lengths.publicKey),
    ),
  );
  const output = key.getClientExtensionResults().prf?.results?.first;
  check(output instanceof ArrayBuffer && output.byteLength === 32);
  signal.throwIfAborted();
  return new Uint8Array(output);
}
