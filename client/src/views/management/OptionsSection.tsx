// Management of predefined drink options: groups ("Milk", pick one) and their options.
//
// There is no delete. Archived groups and options vanish from ordering, stay here behind the
// "Show archived" switch, and still resolve on old orders. Sold out is the temporary state:
// the option stays on the order screen, greyed out.
// Which categories show a group is set in the Menu tab (category dialog).
import { useCallback, useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import Alert from "@mui/material/Alert"
import Box from "@mui/material/Box"
import Button from "@mui/material/Button"
import Chip from "@mui/material/Chip"
import CircularProgress from "@mui/material/CircularProgress"
import Dialog from "@mui/material/Dialog"
import DialogActions from "@mui/material/DialogActions"
import DialogContent from "@mui/material/DialogContent"
import DialogTitle from "@mui/material/DialogTitle"
import Divider from "@mui/material/Divider"
import FormControlLabel from "@mui/material/FormControlLabel"
import IconButton from "@mui/material/IconButton"
import MenuItem from "@mui/material/MenuItem"
import Paper from "@mui/material/Paper"
import Switch from "@mui/material/Switch"
import TextField from "@mui/material/TextField"
import Typography from "@mui/material/Typography"
import AddIcon from "@mui/icons-material/Add"
import EditIcon from "@mui/icons-material/Edit"
import { localizedName, type ManagedOption, type ManagedOptionGroup, type SelectionRule } from "@coffee/shared"
import { apiFetch } from "./apiHelper.js"

type Form = {
  name: string
  nameDe: string
  nameRo: string
  sortOrder: string
  rule: SelectionRule
  replacesMilk: boolean
  extraEspresso: string
}

// Which dialog is open: a group (new when group is missing) or an option of a group.
type Editing =
  | { kind: "group"; group?: ManagedOptionGroup }
  | { kind: "option"; groupId: string; option?: ManagedOption }

const toForm = (entry?: ManagedOptionGroup | ManagedOption): Form => ({
  name: entry?.name ?? "",
  nameDe: entry?.nameDe ?? "",
  nameRo: entry?.nameRo ?? "",
  sortOrder: String(entry?.sortOrder ?? 1),
  rule: entry && "rule" in entry ? entry.rule : "SINGLE",
  replacesMilk: entry && "replacesMilk" in entry ? entry.replacesMilk : false,
  extraEspresso: String(entry && "extraEspresso" in entry ? entry.extraEspresso : 0),
})

const API = "/api/v1/management"

const OptionsSection = ({ token }: { token: string }) => {
  const { t, i18n } = useTranslation()
  const lang = i18n.resolvedLanguage ?? "en"
  const [groups, setGroups] = useState<ManagedOptionGroup[]>([])
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([])
  const [loading, setLoading] = useState(true)
  const [showArchived, setShowArchived] = useState(false)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [form, setForm] = useState<Form>(toForm())
  const [error, setError] = useState("")

  const load = useCallback(async () => {
    try {
      const [groupRes, categoryRes] = await Promise.all([
        apiFetch(token, `${API}/option-groups`),
        apiFetch(token, `${API}/categories`),
      ])
      const groupJson = await groupRes.json() as { data?: ManagedOptionGroup[] }
      const categoryJson = await categoryRes.json() as { data?: { id: string; name: string }[] }
      if (groupJson.data) setGroups(groupJson.data)
      if (categoryJson.data) setCategories(categoryJson.data)
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => { void load() }, [load])

  // Every mutation goes through here so a failure is shown instead of silently ignored.
  const send = async (url: string, method: string, body: unknown): Promise<boolean> => {
    setError("")
    try {
      const res = await apiFetch(token, `${API}${url}`, { method, body: JSON.stringify(body) })
      if (!res.ok) {
        const json = await res.json() as { error?: string }
        setError(json.error ?? t("management.options.saveFailed"))
      }
      await load()
      return res.ok
    } catch {
      setError(t("common.serverError"))
      return false
    }
  }

  const open = (next: Editing) => {
    setError("")
    setForm(toForm(next.kind === "group" ? next.group : next.option))
    setEditing(next)
  }

  const save = async () => {
    if (!editing || !form.name.trim()) return
    const common = {
      name: form.name.trim(),
      nameDe: form.nameDe.trim() || null,
      nameRo: form.nameRo.trim() || null,
      sortOrder: parseInt(form.sortOrder, 10) || 0,
    }
    let ok: boolean
    if (editing.kind === "group") {
      const body = { ...common, rule: form.rule }
      ok = editing.group
        ? await send(`/option-groups/${editing.group.id}`, "PUT", body)
        : await send("/option-groups", "POST", body)
    } else {
      // Locked effect fields are not sent at all; the server rejects changes to them anyway.
      const effects = editing.option?.locked
        ? {}
        : { replacesMilk: form.replacesMilk, extraEspresso: parseFloat(form.extraEspresso) || 0 }
      ok = editing.option
        ? await send(`/options/${editing.option.id}`, "PUT", { ...common, ...effects })
        : await send(`/option-groups/${editing.groupId}/options`, "POST", { ...common, ...effects })
    }
    if (ok) setEditing(null)
  }

  const locked = editing?.kind === "option" && editing.option?.locked === true
  const isNew = editing?.kind === "group" ? !editing.group : !editing?.option
  const visible = groups.filter((g) => showArchived || !g.archived)

  if (loading) {
    return <Box sx={{ display: "flex", justifyContent: "center", pt: 6 }}><CircularProgress /></Box>
  }

  return (
    <Box>
      <Box sx={{ display: "flex", alignItems: "center", gap: 2, mb: 2, flexWrap: "wrap" }}>
        <Typography variant="h6" sx={{ flex: 1 }}>{t("management.options.title")}</Typography>
        <FormControlLabel
          label={t("management.options.showArchived")}
          control={<Switch checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />}
        />
        <Button variant="contained" size="small" startIcon={<AddIcon />} onClick={() => open({ kind: "group" })}>
          {t("management.options.addGroup")}
        </Button>
      </Box>

      {error && !editing && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

      {visible.length === 0 && (
        <Typography color="text.secondary" sx={{ mt: 4, textAlign: "center" }}>{t("management.options.noGroups")}</Typography>
      )}

      {visible.map((group) => {
        const usedBy = categories.filter((c) => group.categoryIds.includes(c.id)).map((c) => c.name)
        return (
          <Paper key={group.id} variant="outlined" data-testid="option-group" sx={{ mb: 2 }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1, px: 2, py: 1, flexWrap: "wrap" }}>
              <Typography fontWeight="bold" sx={{ opacity: group.archived ? 0.5 : 1 }}>
                {localizedName(group, lang)}
              </Typography>
              <Chip
                size="small" variant="outlined"
                label={group.rule === "SINGLE" ? t("management.options.pickOne") : t("management.options.pickAny")}
              />
              {group.archived && <Chip size="small" label={t("management.options.archived")} />}
              <Box sx={{ flex: 1 }} />
              <IconButton
                size="small" aria-label={`${t("common.edit")}: ${localizedName(group, lang)}`}
                onClick={() => open({ kind: "group", group })}
              ><EditIcon fontSize="small" /></IconButton>
              <Button
                size="small" color={group.archived ? "success" : "warning"}
                onClick={() => void send(`/option-groups/${group.id}/archive`, "PATCH", { archived: !group.archived })}
              >
                {group.archived ? t("management.options.unarchive") : t("management.options.archive")}
              </Button>
              <Typography variant="caption" color="text.secondary" sx={{ width: "100%" }}>
                {usedBy.length > 0
                  ? t("management.options.usedBy", { categories: usedBy.join(", ") })
                  : t("management.options.unused")}
              </Typography>
            </Box>
            {group.options.filter((o) => showArchived || !o.archived).map((option) => (
              <Box key={option.id} data-testid="option-row">
                <Divider />
                <Box sx={{ display: "flex", alignItems: "center", gap: 1, px: 2, py: 0.5 }}>
                  <Switch
                    size="small" checked={option.available} disabled={option.archived}
                    inputProps={{ "aria-label": `${t("management.options.available")}: ${localizedName(option, lang)}` }}
                    onChange={() => void send(`/options/${option.id}/availability`, "PATCH", { available: !option.available })}
                  />
                  <Typography variant="body2" sx={{ flex: 1, opacity: option.archived || !option.available ? 0.5 : 1 }}>
                    {localizedName(option, lang)}
                  </Typography>
                  {!option.available && !option.archived && (
                    <Chip size="small" color="warning" label={t("management.options.soldOut")} />
                  )}
                  {option.archived && <Chip size="small" label={t("management.options.archived")} />}
                  <IconButton
                    size="small" aria-label={`${t("common.edit")}: ${localizedName(option, lang)}`}
                    onClick={() => open({ kind: "option", groupId: group.id, option })}
                  ><EditIcon fontSize="small" /></IconButton>
                  <Button
                    size="small" color={option.archived ? "success" : "warning"}
                    onClick={() => void send(`/options/${option.id}/archive`, "PATCH", { archived: !option.archived })}
                  >
                    {option.archived ? t("management.options.unarchive") : t("management.options.archive")}
                  </Button>
                </Box>
              </Box>
            ))}
            {!group.archived && (
              <Box sx={{ p: 1.5 }}>
                <Button size="small" startIcon={<AddIcon />} onClick={() => open({ kind: "option", groupId: group.id })}>
                  {t("management.options.addOption")}
                </Button>
              </Box>
            )}
          </Paper>
        )
      })}

      <Dialog open={editing !== null} onClose={() => setEditing(null)} disableRestoreFocus fullWidth maxWidth="xs">
        <DialogTitle>
          {editing?.kind === "group"
            ? t(isNew ? "management.options.addGroupTitle" : "management.options.editGroup")
            : t(isNew ? "management.options.addOptionTitle" : "management.options.editOption")}
        </DialogTitle>
        <DialogContent sx={{ display: "flex", flexDirection: "column", gap: 2, pt: 2 }}>
          <TextField
            label={t("management.options.nameEn")} value={form.name} autoFocus size="small" sx={{ mt: 1 }}
            helperText={isNew ? undefined : t("management.options.renameHint")}
            inputProps={{ maxLength: 100 }}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          />
          <TextField
            label={t("management.options.nameDe")} value={form.nameDe} size="small" inputProps={{ maxLength: 100 }}
            onChange={(e) => setForm((f) => ({ ...f, nameDe: e.target.value }))}
          />
          <TextField
            label={t("management.options.nameRo")} value={form.nameRo} size="small" inputProps={{ maxLength: 100 }}
            onChange={(e) => setForm((f) => ({ ...f, nameRo: e.target.value }))}
          />
          {editing?.kind === "group" && (
            <TextField
              select label={t("management.options.rule")} value={form.rule} size="small"
              onChange={(e) => setForm((f) => ({ ...f, rule: e.target.value as SelectionRule }))}
            >
              <MenuItem value="SINGLE">{t("management.options.pickOne")}</MenuItem>
              <MenuItem value="MULTI">{t("management.options.pickAny")}</MenuItem>
            </TextField>
          )}
          <TextField
            label={t("management.options.sortOrder")} type="number" value={form.sortOrder} size="small" sx={{ width: 140 }}
            onChange={(e) => setForm((f) => ({ ...f, sortOrder: e.target.value }))}
          />
          {editing?.kind === "option" && (
            <>
              <Divider />
              <Typography variant="subtitle2" color="text.secondary">{t("management.options.effects")}</Typography>
              {locked && <Alert severity="info">{t("management.options.effectsLocked")}</Alert>}
              <FormControlLabel
                label={t("management.options.replacesMilk")}
                control={
                  <Switch
                    checked={form.replacesMilk} disabled={locked}
                    onChange={(e) => setForm((f) => ({ ...f, replacesMilk: e.target.checked }))}
                  />
                }
              />
              <TextField
                label={t("management.options.extraEspresso")} type="number" value={form.extraEspresso} size="small"
                disabled={locked} inputProps={{ min: 0, max: 10, step: 0.5 }}
                onChange={(e) => setForm((f) => ({ ...f, extraEspresso: e.target.value }))}
              />
            </>
          )}
          {error && <Alert severity="error">{error}</Alert>}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditing(null)}>{t("common.cancel")}</Button>
          <Button variant="contained" onClick={() => void save()} disabled={!form.name.trim()}>{t("common.save")}</Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}

export default OptionsSection
