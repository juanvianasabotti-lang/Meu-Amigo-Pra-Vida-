// Página de retorno do link "Não quero mais receber" dos e-mails.
import { observeReveal } from "../app.js";
import { $ } from "../ui.js";

if (new URLSearchParams(location.search).has("erro")) {
  $("[data-unsub-ok]").classList.add("hidden");
  $("[data-unsub-err]").classList.remove("hidden");
}
observeReveal();
