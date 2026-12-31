import { useEffect, useState } from "react";
import { Redirect } from "expo-router";

import { supabase } from "../src/lib/supabase";

export default function Index() {
  const [state, setState] = useState<"loading" | "signedIn" | "signedOut">("loading");

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active) setState(data.session ? "signedIn" : "signedOut");
    });
    return () => {
      active = false;
    };
  }, []);

  if (state === "loading") return null;
  return <Redirect href={state === "signedIn" ? "/home" : "/login"} />;
}
