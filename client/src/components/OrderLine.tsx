import Box from "@mui/material/Box"
import Typography from "@mui/material/Typography"
import { useTranslation } from "react-i18next"
import { localizedName, type OrderItem } from "@coffee/shared"

type Props = {
  item: Pick<OrderItem, "quantity" | "notes" | "options"> & { menuItem: { name: string } }
  fontSize: string
  color?: string
}

// One ordered line as every staff screen shows it: "2× Cappuccino", with the chosen options
// (bold, in the viewer's language) and the free-text note underneath. Options use the same
// text size as the drink: on the barista screen they must not be missed.
const OrderLine = ({ item, fontSize, color }: Props) => {
  const { i18n } = useTranslation()
  const lang = i18n.resolvedLanguage ?? "en"
  return (
    <Box data-testid="order-line">
      <Typography color={color} sx={{ fontSize }}>
        {item.quantity}× {item.menuItem.name}
      </Typography>
      {(item.options.length > 0 || item.notes) && (
        <Typography color={color} sx={{ fontSize, pl: 2 }}>
          <Box component="span" sx={{ fontWeight: "bold" }}>
            {item.options.map((o) => localizedName(o, lang)).join(", ")}
          </Box>
          {item.options.length > 0 && item.notes ? " — " : ""}
          {item.notes}
        </Typography>
      )}
    </Box>
  )
}

export default OrderLine
