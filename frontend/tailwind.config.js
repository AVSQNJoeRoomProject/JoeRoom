/** @type {import('tailwindcss').Config} */

const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;

module.exports = {
    darkMode: ["class"],
    content: [
        "./src/**/*.{js,jsx,ts,tsx}",
        "./public/index.html",
    ],
    theme: {
        extend: {
            fontFamily: {
                sans: ["DM Sans", "ui-sans-serif", "system-ui", "sans-serif"],
                heading: ["Outfit", "ui-sans-serif", "system-ui", "sans-serif"],
                display: ["Outfit", "ui-sans-serif", "system-ui", "sans-serif"],
            },
            fontSize: {
                xs: ["0.8125rem", { lineHeight: "1.125rem" }],
                sm: ["0.9375rem", { lineHeight: "1.375rem" }],
                base: ["1.0625rem", { lineHeight: "1.5" }],
                "app-xs": ["0.8125rem", { lineHeight: "1.125rem" }],
                "app-sm": ["0.9375rem", { lineHeight: "1.375rem" }],
                "app-body": ["1.0625rem", { lineHeight: "1.5" }],
                "app-lg": ["1.125rem", { lineHeight: "1.35" }],
                "app-h3": ["1.125rem", { lineHeight: "1.25" }],
                "app-xl": ["1.125rem", { lineHeight: "1.25" }],
                "app-h2": ["1.375rem", { lineHeight: "1.2" }],
                "app-2xl": ["1.375rem", { lineHeight: "1.2" }],
                "app-h1": ["1.75rem", { lineHeight: "1.1" }],
                "app-display": ["1.75rem", { lineHeight: "1.1" }],
            },
            borderRadius: {
                sm: "8px",
                md: "10px",
                lg: "var(--radius-control)",
                xl: "var(--radius-control)",
                "2xl": "var(--radius-panel)",
                "3xl": "var(--radius-panel)",
                panel: "var(--radius-panel)",
                control: "var(--radius-control)",
                status: "var(--radius-status)",
            },
            colors: {
                canvas: token("canvas"),
                ink: token("ink"),
                surface: token("surface"),
                background: token("canvas"),
                foreground: token("ink"),
                card: {
                    DEFAULT: token("surface"),
                    foreground: token("ink"),
                },
                popover: {
                    DEFAULT: token("surface"),
                    foreground: token("ink"),
                },
                primary: {
                    DEFAULT: token("primary"),
                    foreground: token("primary-foreground"),
                },
                secondary: {
                    DEFAULT: token("secondary"),
                    foreground: token("secondary-foreground"),
                },
                muted: {
                    DEFAULT: token("muted"),
                    foreground: token("muted-foreground"),
                },
                accent: {
                    DEFAULT: token("accent"),
                    foreground: token("accent-foreground"),
                },
                credit: {
                    DEFAULT: token("credit"),
                    foreground: token("credit-foreground"),
                },
                overdue: {
                    DEFAULT: token("overdue"),
                    foreground: token("overdue-foreground"),
                },
                success: {
                    DEFAULT: token("success"),
                    foreground: token("success-foreground"),
                },
                warning: {
                    DEFAULT: token("warning"),
                    foreground: token("warning-foreground"),
                },
                shout: {
                    DEFAULT: token("shout"),
                    foreground: token("shout-foreground"),
                },
                "pie-day": {
                    DEFAULT: token("pie-day"),
                    foreground: token("pie-day-foreground"),
                },
                catalog: token("catalog"),
                people: token("people"),
                inventory: token("inventory"),
                finance: token("finance"),
                reports: token("reports"),
                settings: token("settings"),
                destructive: {
                    DEFAULT: token("overdue"),
                    foreground: token("overdue-foreground"),
                },
                border: token("border"),
                input: token("input"),
                ring: token("ring"),
                chart: {
                    "1": token("chart-1"),
                    "2": token("chart-2"),
                    "3": token("chart-3"),
                    "4": token("chart-4"),
                    "5": token("chart-5"),
                },
            },
            boxShadow: {
                panel: "var(--shadow-panel)",
                control: "var(--shadow-control)",
                floating: "var(--shadow-floating)",
            },
            transitionDuration: {
                "motion-fast": "180ms",
                "motion-standard": "200ms",
                "motion-slow": "220ms",
            },
            transitionTimingFunction: {
                motion: "var(--motion-ease)",
            },
            zIndex: {
                sticky: "var(--z-sticky)",
                header: "var(--z-header)",
                popover: "var(--z-popover)",
                overlay: "var(--z-overlay)",
                modal: "var(--z-modal)",
                dropdown: "var(--z-dropdown)",
                toast: "var(--z-toast)",
            },
            keyframes: {
                "accordion-down": {
                    from: { height: "0" },
                    to: { height: "var(--radix-accordion-content-height)" },
                },
                "accordion-up": {
                    from: { height: "var(--radix-accordion-content-height)" },
                    to: { height: "0" },
                },
            },
            animation: {
                "accordion-down": "accordion-down 0.2s ease-out",
                "accordion-up": "accordion-up 0.2s ease-out",
            },
        },
    },
    plugins: [require("tailwindcss-animate")],
};
