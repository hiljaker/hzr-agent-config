# Kubernetes

## Workload Dasar

- Deployment untuk stateless; StatefulSet hanya bila butuh identitas/storage stabil.
- Set `replicas` minimal 2 untuk layanan production bila anggaran memungkinkan, dan gunakan PodDisruptionBudget agar rollout/node drain tidak menghabiskan kapasitas.
- Tetapkan `resources.requests` dan `limits` berdasarkan pengukuran; jangan menebak angka.
- Gunakan `readinessProbe` agar traffic tidak dikirim sebelum siap, `livenessProbe` untuk restart aman, dan `startupProbe` untuk aplikasi yang lambat start.
- Hormati graceful shutdown: `terminationGracePeriodSeconds` cukup, aplikasi menangani `SIGTERM`, dan `preStop` hook bila perlu.

```yaml
containers:
  - name: app
    image: registry.example/app@sha256:...
    ports: [{ containerPort: 3000 }]
    readinessProbe:
      httpGet: { path: /health/ready, port: 3000 }
      periodSeconds: 5
    livenessProbe:
      httpGet: { path: /health/live, port: 3000 }
      periodSeconds: 10
    resources:
      requests: { cpu: 100m, memory: 128Mi }
      limits: { memory: 256Mi }
```

- Gunakan digest image atau tag immutable; jangan `latest`.
- Konfigurasi lewat ConfigMap/Secret; jangan bake konfigurasi environment ke image. Secret Kubernetes tidak terenkripsi secara default; gunakan enkripsi at-rest/secret manager bila perlu.
- `securityContext`: non-root, `allowPrivilegeEscalation: false`, `readOnlyRootFilesystem` bila memungkinkan, drop capability.

## Rollout dan Migrasi

- Strategi default RollingUpdate; atur `maxUnavailable`/`maxSurge` sesuai kapasitas.
- Job/initContainer untuk migrasi skema; migrasi harus kompatibel dengan versi lama selama rollout (expand-contract).
- Rollout hanya jika readiness lulus. Gunakan `kubectl rollout status` di pipeline.
- Rollback cepat: `kubectl rollout undo` atau redeploy image sebelumnya; pastikan perubahan skema tidak membuat rollback mustahil.
- Hindari `Recreate` untuk layanan yang butuh ketersediaan.

## Networking dan Keamanan

- NetworkPolicy membatasi ingress/egress antar-service; default deny bila memungkinkan.
- Ingress/Service hanya mengekspos port yang perlu.
- RBAC minimal untuk service account aplikasi; jangan memakai default service account dengan akses cluster.
- Jangan menyimpan kubeconfig atau token cluster di image/repo.

## Observability

- Log terstruktur ke stdout/stderr; jangan menulis log ke file di dalam container.
- Expose metric Prometheus bila ada; set alert untuk error rate, latency, restart, dan `OOMKilled`.
- Event Kubernetes dan status rollout adalah sumber diagnosis pertama.

## Anti-pola

- Tanpa probe atau probe yang salah (liveness memeriksa dependency eksternal sehingga memicu restart massal).
- Tanpa resource limit/request.
- Memory limit terlalu rendah hingga OOMKilled berulang.
- Migrasi merusak kompatibilitas mundur saat rolling update.
- Menyimpan secret di ConfigMap atau values yang di-commit.
- `kubectl apply -f` langsung ke production tanpa pipeline/review.
