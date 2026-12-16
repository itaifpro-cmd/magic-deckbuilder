# Command Zone Forge server: Forge's rules engine (forge-gui-web) plus the gateway that runs one Forge
# process per game. Build:  docker build -t commandzone-forge forge-server
# Forge's web module lives on its own branch until it reaches master. The build takes that branch and
# merges the current master into it, so new cards and rule fixes arrive with every build.
# FORGE_MERGE_MASTER=false builds the branch as it is.

# Base images come through Google's Docker Hub mirror: Docker Hub itself refuses anonymous pulls at times.
FROM mirror.gcr.io/library/maven:3.9-eclipse-temurin-21 AS forge
ARG FORGE_REPO=https://github.com/Card-Forge/forge
ARG FORGE_WEB_BRANCH=forge-gui-web
ARG FORGE_MERGE_MASTER=true
WORKDIR /src
RUN git clone --filter=blob:none --branch "$FORGE_WEB_BRANCH" "$FORGE_REPO" forge
WORKDIR /src/forge
# Merge master into the web branch. If that conflicts, keep the branch's code but take master's card
# data (scripts, sets, tokens, formats), so new cards still arrive.
RUN if [ "$FORGE_MERGE_MASTER" = "true" ]; then \
      if git -c user.name=build -c user.email=build@localhost merge --no-edit origin/master; then \
        echo "merged master" > /forge-build.txt; \
      else \
        git merge --abort; \
        git checkout origin/master -- forge-gui/res/cardsfolder forge-gui/res/editions forge-gui/res/tokenscripts \
          forge-gui/res/formats forge-gui/res/blockdata forge-gui/res/lists; \
        echo "branch code, master card data" > /forge-build.txt; \
      fi; \
    else echo "branch as it is" > /forge-build.txt; fi; \
    git log -1 --format='%H %cd' HEAD >> /forge-build.txt; \
    git log -1 --format='master %H %cd' origin/master >> /forge-build.txt
RUN --mount=type=cache,target=/root/.m2 \
    mvn -B -q -Pweb -pl forge-gui-web -am install -DskipTests \
 && mkdir -p /out \
 && cp forge-gui-web/target/forge-gui-web-*-jar-with-dependencies.jar /out/forge-gui-web.jar \
 && cp -r forge-gui/res /out/res \
 # parts of res that a headless Commander table never reads
 && rm -rf /out/res/adventure /out/res/music /out/res/sound \
 # card names stay English, as everywhere in the app (the log names cards the way the board does)
 && rm -f /out/res/languages/cardnames-*.txt \
 && cp /forge-build.txt /out/

FROM mirror.gcr.io/library/eclipse-temurin:21-jre AS jre

FROM mirror.gcr.io/library/node:22-bookworm-slim
ENV JAVA_HOME=/opt/java/openjdk PATH=/opt/java/openjdk/bin:$PATH \
    FORGE_HOME=/opt/forge FORGE_JAR=/opt/forge/forge-gui-web.jar PORT=8080 NODE_ENV=production
COPY --from=jre /opt/java/openjdk /opt/java/openjdk
COPY --from=forge /out /opt/forge
WORKDIR /app
COPY gateway/package.json gateway/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY gateway/src ./src
RUN useradd -r -m -u 10001 forge
USER forge
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "src/server.mjs"]
