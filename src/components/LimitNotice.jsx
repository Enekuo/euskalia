import React from "react";
import { Link } from "react-router-dom";
import { Clock } from "lucide-react";
import { useTranslation } from "@/lib/translations";
import { Reveal } from "@/components/ui/motion-primitives";

// Aviso de límite alcanzado (sustituye al antiguo UpgradeBanner de la versión
// de pago). Neutro: sin "Euskalia PRO", sin "mejorar" ni planes. Explica que se
// ha llegado al límite y ofrece contactar con soporte.
export default function LimitNotice({ to = "/soporte", className = "" }) {
  const { t } = useTranslation();

  const tr = (k, fallback = "") => {
    const val = typeof t === "function" ? t(k) : null;
    if (!val || val === k) return fallback;
    return val;
  };

  return (
    <Reveal
      className={
        "w-full rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden " +
        className
      }
    >
      <div className="relative px-5 py-4 sm:px-6 sm:py-5">
        <div className="relative flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="shrink-0 inline-flex h-10 w-10 items-center justify-center rounded-full bg-blue-50 text-blue-600">
              <Clock className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <div className="text-[16px] sm:text-[18px] font-semibold text-slate-900">
                {tr("upgradeBanner_title", "Has llegado al límite de Euskalia")}
              </div>
              <div className="mt-1 text-[13px] sm:text-[14px] text-slate-600">
                {tr("upgradeBanner_subtitle", "Si necesitas más uso o tienes un caso especial, contáctanos.")}
              </div>
            </div>
          </div>

          <Link
            to={to}
            className="shrink-0 inline-flex items-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-slate-700 font-semibold text-[14px] shadow-sm hover:bg-slate-50 transition-colors duration-fast ease-state"
          >
            {tr("upgradeBanner_cta", "Contactar soporte")}
          </Link>
        </div>
      </div>
    </Reveal>
  );
}
