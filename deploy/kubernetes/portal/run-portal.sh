#!/usr/bin/env bash
set -euo pipefail

cd /opt/dinky
flink_version="${FLINK_VERSION:?Configure FLINK_VERSION}"
test -d "/opt/dinky/extends/flink${flink_version}"
test -f /opt/dinky/config/application-portal.yml
mkdir -p /opt/dinky/state/logs /opt/dinky/state/tmp

classpath="/opt/dinky:/opt/dinky/lib/*:/opt/dinky/config:/opt/dinky/extends/*:/opt/dinky/customJar/*"
classpath="${classpath}:/opt/dinky/extends/flink${flink_version}/dinky/*:/opt/dinky/extends/flink${flink_version}/flink/*:/opt/dinky/extends/flink${flink_version}/*"

# JVM_OPTS contains trusted operator-controlled JVM flags, never credentials.
# exec makes Java PID 1 so Kubernetes SIGTERM reaches Spring graceful shutdown.
exec java ${JVM_OPTS:--Xms512m -Xmx2g -XX:+UseG1GC} \
  -Ddinky.root.path=/opt/dinky/state \
  -Ddinky.logs.path=/opt/dinky/state/logs \
  -Ddruid.mysql.usePingMethod=false \
  -Dlog4j2.isThreadContextMapInheritable=true \
  -cp "${classpath}" org.dinky.Dinky \
  --logging.config=file:/opt/dinky/config/log4j2.xml
