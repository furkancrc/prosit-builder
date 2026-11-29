/**
 * Message de maintien de connexion : pendant une longue génération, le flux ne porte parfois aucun évènement
 * pendant plus d'une minute (un appel au modèle). Un proxy (Traefik, Cloudflare…) coupe les connexions
 * silencieuses ; un message « ping » toutes les 15 s l'en empêche. Renvoie la fonction qui l'arrête.
 */
export function startHeartbeat(send: (o: unknown) => void, everyMs = 15_000): () => void {
  const id = setInterval(() => send({ t: "ping" }), everyMs);
  return () => clearInterval(id);
}
