// Type for Resend API response
interface ResendResponse {
  data?: { id: string } | null;
  id?: string;
  error?: { message: string; name: string } | null;
}

export function acceptedEmailId(response: ResendResponse) {
  if (response.error) return null;
  return response.data?.id || response.id || null;
}
