// A person's messages, and the phone they arrive on.
import { z } from "zod";

const PushToken = z.string().max(200).regex(/^Expo(nent)?PushToken\[[\w:-]+\]$/);
export const PushTokenInput = z.strictObject({ token: PushToken });
export const LogoutRequest = z.object({ pushToken: PushToken.optional() });
export const NotificationList = z.object({
  items: z.array(z.object({ id: z.string(), title: z.string(), body: z.string(), createdAt: z.string(), read: z.boolean(), bookingId: z.string().nullable() })),
});
