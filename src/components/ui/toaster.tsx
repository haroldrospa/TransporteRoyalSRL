
import { CheckCircle2, AlertCircle, Bell } from "lucide-react"
import { useToast } from "@/hooks/use-toast"
import {
  Toast,
  ToastClose,
  ToastDescription,
  ToastProvider,
  ToastTitle,
  ToastViewport,
} from "@/components/ui/toast"

export function Toaster() {
  const { toasts } = useToast()

  return (
    <ToastProvider duration={3500}>
      {toasts.map(function ({ id, title, description, action, variant, ...props }) {
        const isDestructive = variant === "destructive"
        const isSuccess = variant === "success"

        return (
          <Toast key={id} variant={variant} {...props}>
            <div
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                isDestructive
                  ? "bg-white/15 text-white dark:bg-rose-500/20 dark:text-rose-300"
                  : isSuccess
                    ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                    : "bg-royal-blue text-royal-yellow dark:ring-1 dark:ring-royal-yellow/35"
              }`}
            >
              {isDestructive ? (
                <AlertCircle className="h-4 w-4" />
              ) : isSuccess ? (
                <CheckCircle2 className="h-4 w-4" />
              ) : (
                <Bell className="h-4 w-4" />
              )}
            </div>

            <div className="grid gap-0.5 flex-1 min-w-0">
              {title && <ToastTitle>{title}</ToastTitle>}
              {description && (
                <ToastDescription>{description}</ToastDescription>
              )}
            </div>
            {action}
            <ToastClose />
          </Toast>
        )
      })}
      <ToastViewport />
    </ToastProvider>
  )
}
