#!/usr/bin/env bash
# One-time Google Cloud setup for the Forge server on Cloud Run. Run it in Google Cloud Shell
# (https://shell.cloud.google.com), signed in as the owner of the Firebase project:
#   curl -fsSL https://raw.githubusercontent.com/itaifpro-cmd/magic-deckbuilder/main/forge-server/cloudrun/setup.sh | bash
# It creates no server itself: the GitHub workflow .github/workflows/forge-server.yml builds and deploys.
# GitHub Actions signs in without a stored key (Workload Identity Federation), only from this repository.
# Safe to run again.
set -euo pipefail

PROJECT=${PROJECT:-magic-deckbuilder-b4dfe}
REPO=${REPO:-itaifpro-cmd/magic-deckbuilder}
REGION=${REGION:-europe-west1}
BUDGET=${BUDGET:-5}

say() { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
gcloud config set project "$PROJECT" >/dev/null 2>&1
if ! NUMBER=$(gcloud projects describe "$PROJECT" --format='value(projectNumber)' 2>/dev/null); then
  echo "Das Google-Konto $(gcloud config get-value account 2>/dev/null) hat keinen Zugriff auf das Projekt $PROJECT."
  echo "Öffne die Cloud Shell mit dem Google-Konto, dem das Firebase-Projekt gehört (Kontowechsel oben rechts),"
  echo "oder melde dich hier mit ihm an:  gcloud auth login"
  exit 1
fi

say "Abrechnung prüfen"
if [ "$(gcloud billing projects describe "$PROJECT" --format='value(billingEnabled)')" != "True" ]; then
  echo "Das Projekt ist noch im kostenlosen Spark-Tarif. Bitte zuerst auf Blaze umstellen:"
  echo "  https://console.firebase.google.com/project/$PROJECT/usage/details"
  echo "Danach diesen Befehl noch einmal ausführen."
  exit 1
fi
ACCOUNT=$(gcloud billing projects describe "$PROJECT" --format='value(billingAccountName)' | sed 's#billingAccounts/##')

say "Dienste einschalten (dauert etwa eine Minute)"
gcloud services enable run.googleapis.com artifactregistry.googleapis.com iam.googleapis.com \
  iamcredentials.googleapis.com sts.googleapis.com cloudresourcemanager.googleapis.com \
  billingbudgets.googleapis.com >/dev/null

say "Ablage für das Forge-Image (die drei neuesten werden behalten)"
gcloud artifacts repositories describe forge --location "$REGION" >/dev/null 2>&1 \
  || gcloud artifacts repositories create forge --location "$REGION" --repository-format docker \
       --description "Command Zone Forge server" >/dev/null
POLICY=$(mktemp)
cat > "$POLICY" <<JSON
[{"name":"keep-newest","action":{"type":"Keep"},"mostRecentVersions":{"keepCount":3}},
 {"name":"delete-rest","action":{"type":"Delete"},"condition":{"olderThan":"86400s"}}]
JSON
gcloud artifacts repositories set-cleanup-policies forge --location "$REGION" --policy "$POLICY" --no-dry-run >/dev/null
rm -f "$POLICY"

say "Dienstkonten anlegen"
for sa in forge-runtime forge-deployer; do
  gcloud iam service-accounts describe "$sa@$PROJECT.iam.gserviceaccount.com" >/dev/null 2>&1 \
    || gcloud iam service-accounts create "$sa" --display-name "Forge server ($sa)" >/dev/null
done
DEPLOYER="forge-deployer@$PROJECT.iam.gserviceaccount.com"
RUNTIME="forge-runtime@$PROJECT.iam.gserviceaccount.com"
# the server itself gets no rights in the project; the deployer may deploy, push images and read logs
for role in roles/run.admin roles/artifactregistry.writer roles/logging.viewer; do
  gcloud projects add-iam-policy-binding "$PROJECT" --member "serviceAccount:$DEPLOYER" --role "$role" --condition None >/dev/null
done
gcloud iam service-accounts add-iam-policy-binding "$RUNTIME" --member "serviceAccount:$DEPLOYER" \
  --role roles/iam.serviceAccountUser >/dev/null

say "GitHub-Anmeldung ohne Schlüssel einrichten (nur für $REPO)"
gcloud iam workload-identity-pools describe github --location global >/dev/null 2>&1 \
  || gcloud iam workload-identity-pools create github --location global --display-name "GitHub Actions" >/dev/null
gcloud iam workload-identity-pools providers describe github --location global --workload-identity-pool github >/dev/null 2>&1 \
  || gcloud iam workload-identity-pools providers create-oidc github --location global --workload-identity-pool github \
       --display-name "GitHub" --issuer-uri "https://token.actions.githubusercontent.com" \
       --attribute-mapping "google.subject=assertion.sub,attribute.repository=assertion.repository" \
       --attribute-condition "assertion.repository=='$REPO'" >/dev/null
gcloud iam service-accounts add-iam-policy-binding "$DEPLOYER" --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/$NUMBER/locations/global/workloadIdentityPools/github/attribute.repository/$REPO" >/dev/null

say "Budget-Warnung ($BUDGET in der Währung des Abrechnungskontos)"
if gcloud billing budgets list --billing-account "$ACCOUNT" --format='value(displayName)' 2>/dev/null | grep -qx "Command Zone"; then
  echo "Budget besteht schon."
else
  CUR=$(gcloud billing accounts describe "$ACCOUNT" --format='value(currencyCode)' 2>/dev/null || echo EUR)
  gcloud billing budgets create --billing-account "$ACCOUNT" --display-name "Command Zone" \
      --budget-amount "${BUDGET}${CUR:-EUR}" --filter-projects "projects/$PROJECT" \
      --threshold-rule percent=0.5 --threshold-rule percent=0.9 --threshold-rule percent=1.0 >/dev/null \
    && echo "E-Mail-Warnung bei 50 %, 90 % und 100 % von $BUDGET ${CUR:-EUR} im Monat." \
    || echo "Konnte das Budget nicht anlegen – bitte von Hand: https://console.cloud.google.com/billing/$ACCOUNT/budgets"
fi

say "Prüfung"
gcloud iam workload-identity-pools providers describe github --location global --workload-identity-pool github --format 'value(name,state)'
echo "Projektnummer: $NUMBER"

say "Fertig. Sag Claude Bescheid – den Rest (Bauen, Hochladen, App anbinden) erledigt GitHub."
