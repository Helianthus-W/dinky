ARG FLINK_VERSION=1.20
ARG DINKY_VERSION

# 基础镜像固定为确认存在的 release tag，需与 FLINK_VERSION 大版本一致
ARG FLINK_IMAGE_TAG=1.20.2-scala_2.12-java11
FROM flink:${FLINK_IMAGE_TAG}
RUN cp /opt/flink/opt/flink-python*.jar /opt/flink/lib/ && cp /opt/flink/opt/flink-table-planner*.jar /opt/flink/lib/ 2>/dev/null || :
RUN rm -f /opt/flink/lib/flink-table-planner-loader*.jar
ARG FLINK_VERSION
ENV FLINK_VERSION=${FLINK_VERSION}
ENV DINKY_HOME=/opt/dinky/
ENV H2_DB=./tmp/db/h2
ENV JVM_OPTS="-XX:+UseContainerSupport -XX:InitialRAMPercentage=70.0 -XX:MaxRAMPercentage=70.0"


USER root

ADD build/dinky-release*.tar.gz /opt
RUN  mv /opt/dinky-release* /opt/dinky && ln -s /opt/flink/lib/*  /opt/dinky/extends/flink${FLINK_VERSION}/

# release tar excludes JDBC drivers (scope.runtime=provided); stage jars in build/drivers/ before docker build
COPY build/drivers/mysql-connector-java-*.jar /opt/dinky/lib/
COPY build/drivers/ojdbc8-*.jar /opt/dinky/lib/
COPY build/drivers/mssql-jdbc-*.jar /opt/dinky/lib/
# Optional HBase access through Phoenix JDBC:
# COPY build/drivers/phoenix-client-*.jar /opt/dinky/lib/
COPY build/drivers/clickhouse-jdbc-*-all.jar /opt/dinky/lib/
COPY build/drivers/presto-jdbc-*.jar /opt/dinky/lib/
# COPY build/drivers/hive-jdbc-*-standalone.jar /opt/dinky/lib/
COPY build/drivers/paimon-bundle-*.jar /opt/dinky/lib/
# Flink-engine JDBC connector belongs to the version-specific extends dir, not lib
COPY build/drivers/flink-connector-jdbc-*.jar /opt/dinky/extends/flink${FLINK_VERSION}/
# optional: Oracle charset / Paimon S3 / Hadoop client for HDFS-backed Paimon & Hive
# COPY build/drivers/orai18n-*.jar /opt/dinky/lib/
# COPY build/drivers/paimon-s3-*.jar /opt/dinky/lib/
# COPY dinky-client/dinky-client-hadoop/target/dinky-client-hadoop-*.jar /opt/dinky/lib/

WORKDIR /opt/dinky/


RUN mkdir /opt/dinky/customJar && chmod -R 777 /opt/dinky/

EXPOSE 8888

CMD  ./bin/auto.sh startOnPending
