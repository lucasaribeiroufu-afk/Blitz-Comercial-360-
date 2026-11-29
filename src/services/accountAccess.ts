import type { User } from 'firebase/auth';

export interface AccessStatus {
  available: boolean;
  enrolled: boolean;
  expiresAt: number;
}

export async function accountAccess<T>(action: string, data: object = {}, user?: User): Promise<T> {
  const headers: Record<string, string> = {'Content-Type': 'application/json'};
  if (user) headers.Authorization = `Bearer ${await user.getIdToken()}`;
  const response = await fetch('/api/account-access', {
    method: 'POST', headers, body: JSON.stringify({ action, ...data }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Não foi possível verificar o acesso.');
  return result as T;
}
