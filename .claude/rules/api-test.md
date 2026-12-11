---
paths:
  - "apps/api/src/test/**"
---

# Test del backend

_Regole caricate solo quando lavori su questi file; le regole generali sono in CLAUDE.md._

8. **Test**: un test di integrazione che estende `TestIntegrazioneBase`, incluso il caso
   «un tenant non vede i dati di un altro» (vedi `IsolamentoTenantTest`) e il `DELETE` ripetuto
   (idempotenza, vedi `AllegatoControllerTest`).

```bash
cd apps/api && ./mvnw -q test -Dtest=NomeDelTest   # un solo test, non la suite: la esegue la CI
```

In sessione cloud manca Docker: i test con Testcontainers non girano, li verifica la CI (cerca l'errore nel log con `grep`, non leggerlo intero).
