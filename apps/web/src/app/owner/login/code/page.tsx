import { EnterCode } from "../../../../lib/two-step";

export default function Page() {
  return <main className="narrow"><div className="card"><h1>Enter your code</h1><EnterCode /><p><a href="/login">Start again</a></p></div></main>;
}
