import { ServiceView } from "@lms/shared";
import { get } from "../../../../lib/api";
import { Head } from "../../../../lib/frame";
import { Invoices } from "../../../../lib/service";

export default async function Page() {
  return <><Head title="Invoices from Topsolves" /><Invoices items={(await get(ServiceView, "/service")).invoices} /></>;
}
