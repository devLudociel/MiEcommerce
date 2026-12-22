// A local workshop rehearsal uses a separate Firestore collection, never the sales ledger.
export const trialId = 'PRUEBA03-MINIYO';
export const isTrial = (id?: string | null) => import.meta.env.DEV && id === trialId;
export const workshopCollection = (id: string) => (isTrial(id) ? 'workshopTrials' : 'orders');
