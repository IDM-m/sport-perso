// Fonction Edge « rappels » : appelée toutes les 30 minutes par pg_cron (en-tête x-cron-secret).
// Elle demande à la base quels rappels sont dus, les envoie en Web Push et note chaque envoi.
// Les clés VAPID sont créées ici au premier appel et rangées dans push_config (lisible par le
// seul rôle service) : aucune clé n'est jamais tapée ni affichée.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const MESSAGES: Record<string, { title: string; body: string; tab: string }> = {
  seance: { title: "Séance du jour", body: "Pas encore de séance aujourd'hui. Même un circuit maison compte.", tab: "seance" },
  pesee: { title: "Pèse-toi", body: "Ça fait 3 jours sans pesée. Une pesée le matin, à jeun, suffit.", tab: "poids" },
  bilan: { title: "Ton bilan de la semaine", body: "Le bilan du dimanche est prêt sur l'accueil.", tab: "dashboard" },
  repas: { title: "Repas du jour", body: "Rien de noté aujourd'hui. Tes repas récents se remettent en un toucher.", tab: "nutrition" },
};

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: cfg } = await sb.from("push_config").select("*").eq("id", 1).single();
  const secret = req.headers.get("x-cron-secret") || "";
  if (!cfg || secret.length !== cfg.cron_secret.length || secret !== cfg.cron_secret) return json({ erreur: "non autorisé" }, 401);

  if (!cfg.vapid_public || !cfg.vapid_private) {
    const cles = webpush.generateVAPIDKeys();
    const { error } = await sb.from("push_config").update({ vapid_public: cles.publicKey, vapid_private: cles.privateKey }).eq("id", 1);
    if (error) return json({ erreur: "clés" }, 500);
    cfg.vapid_public = cles.publicKey;
    cfg.vapid_private = cles.privateKey;
  }
  webpush.setVapidDetails("https://sport-perso.pages.dev", cfg.vapid_public, cfg.vapid_private);

  // Essai manuel : { "essai": { "user_id": "...", "type": "seance" } } envoie sans rien noter.
  const corps = await req.json().catch(() => ({}));
  const essai = corps?.essai && MESSAGES[corps.essai.type] ? corps.essai : null;
  const dus = essai
    ? [{ user_id: essai.user_id, type: essai.type }]
    : ((await sb.rpc("rappels_a_envoyer", { maintenant: new Date().toISOString() })).data || []);

  let envoyes = 0;
  const jour = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());
  for (const { user_id, type } of dus) {
    const { data: abonnements } = await sb.from("push_abonnements").select("id, endpoint, p256dh, auth").eq("user_id", user_id);
    const m = MESSAGES[type];
    for (const a of abonnements || []) {
      try {
        await webpush.sendNotification({ endpoint: a.endpoint, keys: { p256dh: a.p256dh, auth: a.auth } }, JSON.stringify(m), { TTL: 3600 });
        envoyes++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await sb.from("push_abonnements").delete().eq("id", a.id); // téléphone désabonné
      }
    }
    if (!essai) await sb.from("rappels_envoyes").upsert({ user_id, type, jour });
  }
  return json({ dus: dus.length, envoyes });
});
