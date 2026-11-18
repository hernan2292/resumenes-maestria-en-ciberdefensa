FROM fedora:44

RUN dnf -y install --setopt=install_weak_deps=False \
        iproute iproute-tc iputils iptables-nft nftables \
        tcpdump bind-utils procps-ng traceroute nmap-ncat \
    && dnf clean all

CMD ["sleep", "infinity"]
