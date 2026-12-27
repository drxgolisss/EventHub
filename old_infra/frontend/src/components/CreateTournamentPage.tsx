import { useState, type FormEvent } from "react";
import { disciplineName, type Language, translator } from "../i18n";
import type { TournamentDiscipline, TournamentDraft } from "../../../shared/types";

const disciplines: TournamentDiscipline[] = ["dynamic", "free_continuation", "free", "combined", "multi"];

export function CreateTournamentPage({ language, onCreate }: { language: Language; onCreate: (draft: TournamentDraft) => Promise<void> }) {
  const t = translator(language);
  const [draft, setDraft] = useState<TournamentDraft>({
    name: "",
    description: "",
    date: "",
    time: "10:00",
    discipline: "dynamic",
  });
  const [submitting, setSubmitting] = useState(false);

  function set<K extends keyof TournamentDraft>(key: K, value: TournamentDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    try {
      await onCreate(draft);
    } finally {
      setSubmitting(false);
    }
  }

  return <section className="page-content create-tournament-page">
    <div className="create-intro"><span>＋</span><div><small>{t("newEvent")}</small><h2>{t("createTournament")}</h2><p>{t("registrationOpensOnPublish")}</p></div></div>
    <form className="tournament-form" onSubmit={(event) => void submit(event)}>
      <label><span>{t("tournamentName")}</span><input required maxLength={80} value={draft.name} onChange={(event) => set("name", event.target.value)} placeholder={t("tournamentNamePlaceholder")} /></label>
      <label><span>{t("description")}</span><textarea required maxLength={1200} rows={5} value={draft.description} onChange={(event) => set("description", event.target.value)} placeholder={t("descriptionPlaceholder")} /></label>
      <label><span>{t("discipline")}</span><select value={draft.discipline} onChange={(event) => set("discipline", event.target.value as TournamentDiscipline)}>{disciplines.map((discipline) => <option value={discipline} key={discipline}>{disciplineName(language, discipline)}</option>)}</select></label>
      <div className="form-row"><label><span>{t("date")}</span><input required type="date" min={new Date().toISOString().slice(0, 10)} value={draft.date} onChange={(event) => set("date", event.target.value)} /></label><label><span>{t("startTime")}</span><input required type="time" value={draft.time} onChange={(event) => set("time", event.target.value)} /></label></div>
      <button className="primary-button publish-button" disabled={submitting}>{submitting ? t("publishing") : t("publishTournament")}</button>
    </form>
  </section>;
}
