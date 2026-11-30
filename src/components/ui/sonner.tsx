import { Toaster as Sonner, type ToasterProps } from 'sonner'

// Toasts take their colours from the look, not from a system theme.
const Toaster = (props: ToasterProps) => (
  <Sonner
    position="top-center"
    className="toaster group"
    toastOptions={{
      style: {
        background: 'var(--raise)',
        color: 'var(--ink)',
        border: '1px solid var(--line-strong)',
        borderRadius: 'var(--radius-control)',
        fontFamily: 'var(--font-text)',
        fontSize: 'var(--fs-body)',
      },
    }}
    {...props}
  />
)

export { Toaster }
