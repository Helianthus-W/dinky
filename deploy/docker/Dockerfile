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
RUN  mv /opt/dinky-release* /opt/dinky && ln -s /opt/flink/lib/*  /opt/dinky/extends/flink${FLINK_VERSION}/ && mkdir /opt/dinky/config/static
ADD  build/dist/ /opt/dinky/config/static

WORKDIR /opt/dinky/


RUN mkdir /opt/dinky/customJar && chmod -R 777 /opt/dinky/

EXPOSE 8888

CMD  ./bin/auto.sh startOnPending
