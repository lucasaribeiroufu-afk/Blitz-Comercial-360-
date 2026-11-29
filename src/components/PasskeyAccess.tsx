import { useEffect, useState, type FormEvent } from 'react';
import { startAuthentication, startRegistration, browserSupportsWebAuthn,
  type PublicKeyCredentialCreationOptionsJSON, type PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import { reauthenticateWithPopup, signInWithCustomToken, type User } from 'firebase/auth';
import { ScanFace } from 'lucide-react';
import { auth, googleProvider, logOut } from '../lib/firebase';
import { accountAccess } from '../services/accountAccess';

type Request<T> = {options: T; ticket: string};
const actionClass = 'flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3.5 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50';
const fieldClass = 'w-full rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-3.5 text-base tracking-widest text-white outline-none focus:border-indigo-400';

export function PasskeyAccess({ user, enrollment, onClose }: {user?: User; enrollment?: boolean; onClose?: () => void}) {
  const [pin, setPin] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  const [signIn, setSignIn] = useState<Request<PublicKeyCredentialRequestOptionsJSON>>();
  const [registration, setRegistration] = useState<Request<PublicKeyCredentialCreationOptionsJSON>>();
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (enrollment || !browserSupportsWebAuthn()) return;
    let active = true;
    const refresh = async () => {
      try {
        const challenge = await accountAccess<Request<PublicKeyCredentialRequestOptionsJSON>>('sign-in-options');
        if (active) setSignIn(challenge);
      } catch (error) {
        if (active) setError((error as Error).message);
      }
    };
    void refresh();
    const timer = window.setInterval(refresh, 4 * 60_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [enrollment, retry]);

  async function confirmGoogle() {
    if (!user) return;
    setWorking(true);
    setError('');
    try {
      await reauthenticateWithPopup(user, googleProvider);
      await user.getIdToken(true);
      const request = await accountAccess<Request<PublicKeyCredentialCreationOptionsJSON>>('enrollment-options', {}, user);
      setRegistration(request);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setWorking(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    if (!/^\d{8}$/.test(pin)) return setError('Digite os oito dígitos do PIN.');
    if (enrollment && pin !== confirmation) return setError('Os dois PINs precisam ser iguais.');
    setWorking(true);
    try {
      if (enrollment && registration && user) {
        const credential = await startRegistration({optionsJSON: registration.options});
        await accountAccess('enroll', {credential, pin, ticket: registration.ticket}, user);
        await logOut();
      } else if (signIn) {
        const credential = await startAuthentication({optionsJSON: signIn.options});
        const {token} = await accountAccess<{token: string}>('sign-in', {credential, pin, ticket: signIn.ticket});
        await signInWithCustomToken(auth, token);
      }
    } catch (error) {
      setError((error as Error).name === 'NotAllowedError' ? 'Verificação cancelada ou expirada. Tente novamente.' : (error as Error).message);
      if (enrollment) setRegistration(undefined);
      else { setSignIn(undefined); setRetry(value => value + 1); }
    } finally {
      setPin('');
      setConfirmation('');
      setWorking(false);
    }
  }

  return (
    <section className="space-y-3" aria-labelledby="passkey-title">
      <h2 id="passkey-title" className="text-base font-semibold text-white">
        {enrollment ? 'Cadastrar PIN e chave de acesso' : 'Entrar com PIN e chave de acesso'}
      </h2>
      <p className="text-sm leading-relaxed text-zinc-400">
        {enrollment
          ? 'No iPhone, confirme com Face ID quando o sistema solicitar e salve a chave no app Senhas.'
          : 'No iPhone, use Face ID quando solicitado. No computador, escolha usar uma chave do celular e escaneie o QR exibido pelo navegador.'}
      </p>
      {enrollment && <p className="text-sm text-zinc-400">Após o cadastro, a conta exigirá o PIN e a chave. Guarde acesso ao gerenciador que armazena a chave.</p>}
      {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
      {!browserSupportsWebAuthn() ? (
        <p role="status" className="text-sm text-zinc-400">Use um navegador compatível com chaves de acesso.</p>
      ) : enrollment && !registration ? (
        <button type="button" className={actionClass} disabled={working} onClick={confirmGoogle}>
          {working ? 'Confirmando…' : 'Confirmar conta Google'}
        </button>
      ) : (
        <form className="space-y-3" onSubmit={submit}>
          <label className="block space-y-1 text-sm text-zinc-200">
            <span>{enrollment ? 'Crie um PIN de oito dígitos' : 'PIN de oito dígitos'}</span>
            <input className={fieldClass} required type="password" inputMode="numeric" maxLength={8}
              autoComplete={enrollment ? 'new-password' : 'current-password'} pattern="[0-9]{8}"
              value={pin} onChange={event => setPin(event.target.value.replace(/\D/g, ''))} />
          </label>
          {enrollment && <label className="block space-y-1 text-sm text-zinc-200">
            <span>Confirme o PIN</span>
            <input className={fieldClass} required type="password" inputMode="numeric" maxLength={8}
              autoComplete="new-password" pattern="[0-9]{8}" value={confirmation}
              onChange={event => setConfirmation(event.target.value.replace(/\D/g, ''))} />
          </label>}
          <button className={actionClass} disabled={working || (!enrollment && !signIn)}>
            <ScanFace size={19} aria-hidden />
            {working ? 'Verificando…' : enrollment ? 'Cadastrar chave' : 'Verificar e entrar'}
          </button>
          {!enrollment && !signIn && error && <button type="button"
            className="text-sm text-indigo-300 hover:underline" onClick={() => {setError(''); setRetry(value => value + 1);}}>Tentar novamente</button>}
        </form>
      )}
      {onClose && <button type="button" className="py-2 text-sm text-zinc-300 hover:text-white"
        onClick={onClose} disabled={working}>Cancelar</button>}
    </section>
  );
}
