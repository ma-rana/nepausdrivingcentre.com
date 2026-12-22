import { me } from "../../../lib/api";

export default async function Page() {
  const { name } = await me();
  return <><h1>Welcome, {name}</h1><p>Your dashboard will show today&rsquo;s lessons here once bookings are built.</p></>;
}
