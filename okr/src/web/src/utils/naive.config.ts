import { GlobalThemeOverrides } from "naive-ui"

/** Naive UI 主题覆盖：尺寸、圆角两套主题共用，颜色分浅色 / 深色（深色配合 darkTheme 使用） */
export function themeOverrides(dark: boolean): GlobalThemeOverrides {
    const c = dark
        ? { border: "rgba(255, 255, 255, 0.14)", text2: "#AEAEB2", title: "#F2F2F2", input: "#242426", thColor: "rgba(255, 255, 255, 0.04)", tag: "rgba(255, 255, 255, 0.08)", tagText: "#98989D", tagError: "rgba(245, 34, 45, 0.16)", radioDisabled: "#5C5C60", checkboxBorder: "#6E6E73", tooltip: "rgba(60, 60, 64, 0.95)", pagination: "transparent" }
        : { border: "#e8e8e8", text2: "#606266", title: "#303133", input: "#fff", thColor: "#F8F8F9", tag: "rgba(167, 171, 181, 0.1)", tagText: "#A7ABB5", tagError: "#FFF1F0", radioDisabled: "#C0C0C0", checkboxBorder: "#B1B3B7", tooltip: "rgba(81, 90, 110, 0.75)", pagination: "#ffffff" }
    return {
        common: {
            primaryColor: "#84C56A",
            primaryColorHover: "#a2d98d",
            heightMedium: "32px",
            heightLarge: "36px",
            borderColor: c.border,
            borderRadius: "4px",
            textColor2: c.text2,
            errorColor: "#FF0000",
        },
        Button: {
            paddingMedium: "11px 36px",
            paddingSmall: "0 15px",
            heightSmall: "32px",
            heightMedium: "36px",
            fontWeightStrong: "400",
        },
        Input: {
            heightSmall: "30px",
            borderRadius: "4px",
            color: c.input,
            colorFocus: c.input,
            border: `1px solid ${c.border}`,
        },
        Tag: {
            borderRadius: "4px",
            color: c.tag,
            textColor: c.tagText,
            fontSizeMedium: "12px",
            heightMedium: "24px",
            textColorError: "#F5222D",
            colorError: c.tagError,
        },
        Card: {
            paddingHuge: "24px 24px 24px",
            borderRadius: "12px",
            titleTextColor: c.title,
        },
        Form: {
            feedbackHeightMedium: "16px",
            feedbackFontSizeMedium: "12px",
            labelTextColor: c.text2,
            feedbackTextColorError: "#FF0000",
            asteriskColor: "#FF0000",
        },
        Dialog: {
            padding: "24px",
            borderRadius: "16px",
        },
        Radio: {
            dotColorDisabled: c.radioDisabled,
            textColor: c.text2,
        },
        Checkbox: {
            borderRadius: "99px",
            sizeMedium: "18px",
            border: `1px solid ${c.checkboxBorder}`,
        },
        DataTable: {
            thColor: c.thColor,
            thTextColor: c.text2,
            thPaddingMedium: "8px",
            tdPaddingMedium: "8px",
            thPaddingLarge: "8px",
            emptyPadding: "13px 0",
        },
        Popover: {
            borderRadius: "8px",
        },
        Tooltip: {
            color: c.tooltip,
        },
        Tabs: {
            tabFontWeightActive: "500",
            tabTextColorLine: c.text2,
        },
        Drawer: {
            bodyPadding: "16px 24px 24px 24px",
        },
        Pagination: {
            buttonColor: c.pagination,
        },
    }
}
