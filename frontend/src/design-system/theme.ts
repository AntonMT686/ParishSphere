import type {} from '@mui/x-data-grid/themeAugmentation';
import { alpha, createTheme, darken, type PaletteMode, type Shadows, type Theme } from '@mui/material/styles';
import { fontFamily, palette, radius, shadowScale } from './tokens';

/**
 * The application theme. Every visual decision (colour, type scale, spacing rhythm, elevation and the
 * look of each MUI component) lives here, so pages stay free of one-off styling.
 */
export function buildTheme(mode: PaletteMode, primaryOverride?: string | null): Theme {
  const p = palette[mode];
  const primary = primaryOverride || p.primary;
  const light = mode === 'light';
  const shadows = shadowScale(mode) as Shadows;
  const focusRing = `0 0 0 3px ${alpha(primary, light ? 0.18 : 0.32)}`;
  const headerCell = {
    backgroundColor: p.subtle,
    color: p.textSecondary,
    fontSize: '0.75rem',
    fontWeight: 600,
    letterSpacing: '0.04em',
    textTransform: 'uppercase' as const,
  };

  return createTheme({
    palette: {
      mode,
      primary: { main: primary },
      secondary: { main: p.secondary },
      success: { main: p.success },
      warning: { main: p.warning },
      error: { main: p.error },
      info: { main: p.info },
      background: { default: p.background, paper: p.paper },
      text: { primary: p.textPrimary, secondary: p.textSecondary },
      divider: p.divider,
      action: { hover: alpha(primary, light ? 0.05 : 0.1), selected: alpha(primary, light ? 0.1 : 0.18) },
    },
    shape: { borderRadius: radius.control },
    shadows,
    typography: {
      fontFamily,
      fontSize: 14,
      h1: { fontSize: '1.875rem', fontWeight: 700, letterSpacing: '-0.025em', lineHeight: 1.2 },
      h2: { fontSize: '1.5rem', fontWeight: 700, letterSpacing: '-0.02em', lineHeight: 1.25 },
      h3: { fontSize: '1.125rem', fontWeight: 600, letterSpacing: '-0.012em', lineHeight: 1.35 },
      h4: { fontSize: '1rem', fontWeight: 600, letterSpacing: '-0.01em', lineHeight: 1.4 },
      h5: { fontSize: '1rem', fontWeight: 600, letterSpacing: '-0.01em', lineHeight: 1.4 },
      h6: { fontSize: '0.9375rem', fontWeight: 600, letterSpacing: '-0.005em', lineHeight: 1.4 },
      subtitle1: { fontWeight: 600 },
      subtitle2: { fontWeight: 600, color: p.textSecondary },
      body1: { fontSize: '0.9375rem', lineHeight: 1.6 },
      body2: { fontSize: '0.875rem', lineHeight: 1.55 },
      caption: { fontSize: '0.75rem', lineHeight: 1.5 },
      overline: { fontSize: '0.6875rem', fontWeight: 700, letterSpacing: '0.08em', lineHeight: 1.6 },
      button: { textTransform: 'none', fontWeight: 600, letterSpacing: 0 },
    },
    components: {
      MuiCssBaseline: {
        styleOverrides: {
          html: { WebkitFontSmoothing: 'antialiased', MozOsxFontSmoothing: 'grayscale', textRendering: 'optimizeLegibility' },
          body: { fontFeatureSettings: '"cv11", "ss01"', fontVariantNumeric: 'tabular-nums' },
          '::selection': { backgroundColor: alpha(primary, 0.2) },
          '*::-webkit-scrollbar': { width: 10, height: 10 },
          '*::-webkit-scrollbar-thumb': {
            backgroundColor: alpha(p.textSecondary, light ? 0.28 : 0.35),
            borderRadius: 10,
            border: `2px solid transparent`,
            backgroundClip: 'content-box',
          },
          '*::-webkit-scrollbar-track': { background: 'transparent' },
        },
      },
      // ---------------------------------------------------------------- surfaces
      MuiPaper: {
        defaultProps: { elevation: 0 },
        styleOverrides: { rounded: { borderRadius: radius.card }, outlined: { borderColor: p.divider } },
      },
      MuiCard: {
        defaultProps: { variant: 'outlined' },
        styleOverrides: {
          root: {
            borderRadius: radius.card,
            borderColor: p.divider,
            boxShadow: shadows[1],
            backgroundImage: 'none',
            transition: 'box-shadow 160ms ease, border-color 160ms ease, transform 160ms ease',
          },
        },
      },
      MuiCardHeader: {
        defaultProps: { titleTypographyProps: { variant: 'h4' }, subheaderTypographyProps: { variant: 'body2' } },
        styleOverrides: {
          root: { padding: '18px 20px 10px' },
          title: { fontSize: '1rem', fontWeight: 600, letterSpacing: '-0.01em', lineHeight: 1.4 },
          subheader: { marginTop: 2, color: p.textSecondary, fontSize: '0.8125rem' },
          action: { margin: 0, alignSelf: 'center' },
        },
      },
      MuiCardContent: {
        styleOverrides: { root: { padding: 20, '&:last-child': { paddingBottom: 20 } } },
      },
      MuiDivider: { styleOverrides: { root: { borderColor: p.divider } } },
      MuiAppBar: {
        styleOverrides: { root: { backgroundImage: 'none' } },
      },
      MuiDrawer: {
        styleOverrides: { paper: { backgroundImage: 'none' } },
      },
      // ---------------------------------------------------------------- actions
      MuiButton: {
        defaultProps: { disableElevation: true },
        styleOverrides: {
          root: {
            borderRadius: radius.control,
            paddingInline: 14,
            minHeight: 36,
            transition: 'background-color 140ms ease, box-shadow 140ms ease, border-color 140ms ease, color 140ms ease',
            '&.Mui-focusVisible': { boxShadow: focusRing },
          },
          sizeSmall: { minHeight: 30, paddingInline: 10, fontSize: '0.8125rem' },
          sizeLarge: { minHeight: 44, paddingInline: 20, fontSize: '0.9375rem' },
          containedPrimary: {
            backgroundImage: `linear-gradient(180deg, ${alpha('#fff', 0.08)} 0%, ${alpha('#fff', 0)} 100%)`,
            boxShadow: `0 1px 2px ${alpha(darken(primary, 0.5), 0.25)}, inset 0 1px 0 ${alpha('#fff', 0.12)}`,
            '&:hover': { backgroundColor: darken(primary, 0.12), boxShadow: `0 4px 12px ${alpha(primary, 0.3)}` },
          },
          outlined: {
            borderColor: p.border,
            backgroundColor: p.paper,
            '&:hover': { borderColor: alpha(primary, 0.5), backgroundColor: alpha(primary, 0.04) },
          },
          text: { '&:hover': { backgroundColor: alpha(primary, 0.06) } },
        },
      },
      MuiIconButton: {
        styleOverrides: {
          // Only default-coloured icon buttons are toned down; `color="inherit"` (e.g. on coloured headers) is left alone.
          root: ({ ownerState }) => ({
            borderRadius: 10,
            transition: 'background-color 140ms ease, color 140ms ease',
            '&.Mui-focusVisible': { boxShadow: focusRing },
            ...((!ownerState.color || ownerState.color === 'default') && {
              color: p.textSecondary,
              '&:hover': { backgroundColor: alpha(primary, 0.07), color: p.textPrimary },
            }),
          }),
        },
      },
      MuiToggleButton: {
        styleOverrides: { root: { textTransform: 'none', fontWeight: 600, borderColor: p.border } },
      },
      MuiFab: { styleOverrides: { root: { boxShadow: shadows[3] } } },
      MuiLink: {
        defaultProps: { underline: 'hover' },
        styleOverrides: { root: { fontWeight: 500 } },
      },
      // ---------------------------------------------------------------- inputs
      MuiTextField: { defaultProps: { size: 'small', fullWidth: true } },
      MuiOutlinedInput: {
        styleOverrides: {
          root: {
            borderRadius: radius.control,
            backgroundColor: light ? p.paper : alpha(p.subtle, 0.6),
            transition: 'box-shadow 140ms ease, border-color 140ms ease',
            '& .MuiOutlinedInput-notchedOutline': { borderColor: p.border },
            '&:hover:not(.Mui-disabled):not(.Mui-error) .MuiOutlinedInput-notchedOutline': { borderColor: alpha(p.textSecondary, 0.6) },
            '&.Mui-focused': { boxShadow: focusRing },
            '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderWidth: 1, borderColor: primary },
            '&.Mui-disabled': { backgroundColor: p.subtle },
          },
        },
      },
      MuiInputLabel: { styleOverrides: { root: { fontSize: '0.875rem' } } },
      MuiFormHelperText: { styleOverrides: { root: { marginLeft: 2, marginTop: 4 } } },
      MuiFormLabel: { styleOverrides: { root: { fontWeight: 500 } } },
      MuiSwitch: {
        styleOverrides: {
          switchBase: { '&.Mui-checked + .MuiSwitch-track': { opacity: 1 } },
          track: { borderRadius: 10, backgroundColor: alpha(p.textSecondary, 0.4), opacity: 1 },
        },
      },
      MuiCheckbox: { styleOverrides: { root: { color: alpha(p.textSecondary, 0.7) } } },
      MuiRadio: { styleOverrides: { root: { color: alpha(p.textSecondary, 0.7) } } },
      MuiAutocomplete: {
        styleOverrides: { paper: { borderRadius: 10, border: `1px solid ${p.divider}`, boxShadow: shadows[4] } },
      },
      // ---------------------------------------------------------------- data display
      MuiChip: {
        styleOverrides: {
          root: { fontWeight: 600, borderRadius: radius.chip, letterSpacing: '0.005em' },
          sizeSmall: { height: 22, fontSize: '0.75rem' },
          labelSmall: { paddingInline: 8 },
          outlined: { borderColor: p.border },
        },
      },
      MuiTableCell: {
        styleOverrides: {
          root: { borderBottomColor: p.divider, paddingTop: 10, paddingBottom: 10 },
          head: headerCell,
          sizeSmall: { paddingTop: 8, paddingBottom: 8 },
        },
      },
      MuiTableRow: {
        styleOverrides: {
          root: { '&:last-of-type > td': { borderBottom: 0 }, '&.MuiTableRow-hover:hover': { backgroundColor: alpha(primary, 0.035) } },
        },
      },
      MuiDataGrid: {
        styleOverrides: {
          root: {
            border: 0,
            '--DataGrid-rowBorderColor': p.divider,
            '--DataGrid-containerBackground': p.subtle,
            '& .MuiDataGrid-columnHeader': { ...headerCell, backgroundColor: p.subtle },
            '& .MuiDataGrid-columnHeaderTitle': { fontWeight: 600 },
            '& .MuiDataGrid-columnSeparator': { color: p.divider },
            '& .MuiDataGrid-row:hover': { backgroundColor: alpha(primary, 0.035) },
            '& .MuiDataGrid-row.Mui-selected': { backgroundColor: alpha(primary, 0.08) },
            '& .MuiDataGrid-cell:focus, & .MuiDataGrid-cell:focus-within, & .MuiDataGrid-columnHeader:focus, & .MuiDataGrid-columnHeader:focus-within': { outline: 'none' },
            '& .MuiDataGrid-footerContainer': { borderTopColor: p.divider, minHeight: 52 },
          },
        },
      },
      MuiAvatar: { styleOverrides: { root: { fontWeight: 600, fontSize: '0.875rem' } } },
      MuiBadge: { styleOverrides: { badge: { fontWeight: 700, fontSize: '0.6875rem', minWidth: 18, height: 18 } } },
      MuiListItemButton: {
        styleOverrides: {
          root: {
            borderRadius: radius.control,
            '&.Mui-selected': { backgroundColor: alpha(primary, 0.1), color: primary },
            '&.Mui-selected:hover': { backgroundColor: alpha(primary, 0.14) },
            '&.Mui-selected .MuiListItemIcon-root': { color: primary },
          },
        },
      },
      MuiListItemIcon: { styleOverrides: { root: { color: p.textSecondary } } },
      MuiListSubheader: { styleOverrides: { root: { fontWeight: 700, letterSpacing: '0.06em' } } },
      MuiTooltip: {
        defaultProps: { arrow: true },
        styleOverrides: {
          tooltip: { backgroundColor: light ? '#1B2240' : '#2A3355', fontSize: '0.75rem', fontWeight: 500, borderRadius: 6, padding: '6px 10px' },
          arrow: { color: light ? '#1B2240' : '#2A3355' },
        },
      },
      MuiSkeleton: { styleOverrides: { root: { borderRadius: 6 } } },
      MuiLinearProgress: { styleOverrides: { root: { borderRadius: 4 } } },
      // ---------------------------------------------------------------- navigation
      MuiTabs: {
        styleOverrides: {
          root: { minHeight: 44 },
          indicator: { height: 3, borderRadius: '3px 3px 0 0' },
        },
      },
      MuiTab: {
        styleOverrides: {
          root: { textTransform: 'none', fontWeight: 600, minHeight: 44, paddingInline: 14 },
        },
      },
      MuiBreadcrumbs: { styleOverrides: { root: { fontSize: '0.8125rem', color: p.textSecondary }, separator: { marginInline: 6 } } },
      MuiStepIcon: { styleOverrides: { text: { fontWeight: 700 } } },
      MuiMenu: {
        styleOverrides: {
          paper: { borderRadius: 10, border: `1px solid ${p.divider}`, boxShadow: shadows[4], marginTop: 4 },
          list: { padding: 6 },
        },
      },
      MuiMenuItem: {
        styleOverrides: { root: { borderRadius: 6, minHeight: 36, fontSize: '0.875rem', '&.Mui-selected': { backgroundColor: alpha(primary, 0.1) } } },
      },
      MuiPopover: { styleOverrides: { paper: { borderRadius: 12, border: `1px solid ${p.divider}`, boxShadow: shadows[4] } } },
      MuiPagination: { styleOverrides: { root: { '& .MuiPaginationItem-root': { fontWeight: 600 } } } },
      // ---------------------------------------------------------------- feedback
      MuiDialog: {
        styleOverrides: {
          paper: { borderRadius: 16, boxShadow: shadows[24], border: light ? 'none' : `1px solid ${p.divider}` },
        },
      },
      MuiBackdrop: {
        styleOverrides: { root: { '&:not(.MuiBackdrop-invisible)': { backgroundColor: alpha('#0B1020', light ? 0.45 : 0.65), backdropFilter: 'blur(2px)' } } },
      },
      MuiDialogTitle: { styleOverrides: { root: { fontSize: '1.125rem', fontWeight: 700, letterSpacing: '-0.012em', padding: '20px 24px 10px' } } },
      MuiDialogContent: { styleOverrides: { root: { padding: '10px 24px 16px' } } },
      MuiDialogActions: {
        styleOverrides: { root: { padding: '12px 24px 20px', gap: 4, '& > :not(style) ~ :not(style)': { marginLeft: 4 } } },
      },
      MuiAlert: {
        styleOverrides: {
          root: { borderRadius: 10, alignItems: 'center', fontSize: '0.875rem' },
          standard: { border: '1px solid', borderColor: 'transparent' },
          standardInfo: { borderColor: alpha(p.info, 0.25) },
          standardSuccess: { borderColor: alpha(p.success, 0.25) },
          standardWarning: { borderColor: alpha(p.warning, 0.3) },
          standardError: { borderColor: alpha(p.error, 0.25) },
          message: { paddingBlock: 6 },
        },
      },
      MuiSnackbarContent: { styleOverrides: { root: { borderRadius: 10 } } },
      MuiAccordion: {
        defaultProps: { disableGutters: true, elevation: 0 },
        styleOverrides: { root: { border: `1px solid ${p.divider}`, borderRadius: radius.card, '&:before': { display: 'none' } } },
      },
    },
  });
}
